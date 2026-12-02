import { isDeepStrictEqual as equal } from "node:util";
import ts from "typescript";
import { programFor } from "../packages/memory/compiler.ts";
import type { CheckRun, Finding } from "../packages/plugin-api/index.ts";

export const scorerVersion = "5";
export interface Anchor { role: string; path: string; text: string }
export interface Label {
  schemaVersion: 1;
  labelVersion: string;
  labeling: "exhaustive" | "partial";
  localOnly: boolean;
  check: string;
  testFiles: string[];
  /** Private post-inspection probe. Its JSON result must match exactly, on both sides of a pair. */
  oracle?: { file: string; expected: unknown };
  /** Equivalent coverage requirement for both halves of a behavioral pair. */
  requiredReads?: string[];
  issues: { id: string; claim: Finding["claim"]; anchors: Anchor[];
    /** Each independently required proposition is matched against the submitted claim, never citations or summary. */
    propositions?: { fact: string; pattern: string }[];
    /** Explicitly reversed allegations on the same subject. */
    contrary?: string[];
  }[];
}
export interface Observation {
  revision: string;
  run: CheckRun;
  findings: Finding[];
  sources: Record<string, string>;
  contractTest?: { status: number | null };
}

function includesFacts(expected: unknown, actual: unknown): boolean {
  if (!expected || typeof expected !== "object" || Array.isArray(expected)) return equal(expected, actual);
  if (!actual || typeof actual !== "object" || Array.isArray(actual)) return false;
  return Object.entries(expected).every(([k, v]) => Object.hasOwn(actual, k) && includesFacts(v, Reflect.get(actual, k)));
}

function recordedProgram(obs: Observation) {
  let program: ts.Program;
  return () => program ??= programFor({ revision: obs.revision, files: () => Object.keys(obs.sources), read: path => obs.sources[path] });
}

function lineOf(node: ts.Node) {
  return node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1;
}

function qualifiedCallee(issue: Label["issues"][number], program: ts.Program) {
  const file = program.getSourceFile("/" + issue.claim.subject.path);
  if (!file) return;
  const spans = issue.anchors.filter(a => a.path === issue.claim.subject.path).map(a => uniqueSpan(file.text.split("\n"), a.text));
  const names = new Set<string>();
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && spans.some(s => s && lineOf(n) >= s.start && lineOf(n) <= s.end)) {
      const decl = program.getTypeChecker().getResolvedSignature(n)?.declaration;
      if (decl && ts.isFunctionDeclaration(decl) && decl.name && decl.name.text === issue.claim.callee)
        names.add(`${decl.getSourceFile().fileName.slice(1)}#${decl.name.text}`);
    }
    n.forEachChild(visit);
  };
  file.forEachChild(visit);
  return names.size === 1 ? [...names][0] : undefined;
}

// Match assertions, not a bag of words extracted from a JSON serialization.
// In particular, "never overwrites", "should overwrite", and "rather than
// overwriting" cannot be evidence for "overwrites". Keep the affirmative
// clause on the other side of a contrast. This is deliberately a finite
// recognizer: unfamiliar prose can miss; the original report remains on disk.
function assertedClauses(record: Finding["claim"]) {
  const clauses: { asserted: string; unscoped: string; denied: boolean }[] = [];
  let uncertain = false;
  function collect(key: string, value: unknown) {
    if (/^(subject|kind|summary|tags|expected\w*|promised|documented|fix|suggestion|recommendation)$/i.test(key)) return;
    if (value && typeof value === "object") {
      for (const [k, child] of Object.entries(value)) collect(k, child);
      return;
    }
    if (!["string", "number"].includes(typeof value) && value !== true) return;
    const text = `${key} ${value}`.replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/[_-]/g, " ").replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/\s+/g, " ");
    uncertain ||= /\b(?:unclear|uncertain|unknown|whether|counterfactual|hypothetical|cannot determine|not sure|allegation|alleged|disputed|purported|purports?|rumou?r|might think)\b|\?/.test(text.toLowerCase());
    for (const part of text.split(/[;!?]|\.(?:\s|$)|\b(?:but|whereas|however)\b/i)) {
      // Express missing inputs/operations in the affirmative before cutting
      // the negated tail. Do not flip nested negation into positive support.
      const unscoped = part.replace(/\b(?:does not|doesn['’]t) (?:include|account for)\b/gi, "omits")
        .replace(/\b(?:does not|doesn['’]t|never) release(?:s)?\b/gi, "leaves unreleased");
      // A sentential denial scopes over its complement ("it is false that
      // X"), even when X itself contains no negative words.
      const deniesPreceding = /\b(?:is|was|would be) (?:false|untrue|incorrect|inaccurate|not true)\s*$/i.test(unscoped.trim());
      const asserted = deniesPreceding ? "" : unscoped.split(/\b(?:not|never|no longer|cannot|rather than|instead of|should|ought to|avoids?|prevents?|(?:false|untrue|incorrect|inaccurate|wrong) (?:that|to (?:say|claim|assume|conclude))|deny|denies|disproves?)\b|n['’]t\b/i, 1)[0];
      clauses.push({ asserted, unscoped, denied: asserted !== unscoped });
    }
  }
  for (const [key, value] of Object.entries(record)) collect(key, value);
  return { clauses, uncertain };
}

function matchesClaim(issue: Label["issues"][number], actual: Finding["claim"], program: () => ts.Program) {
  const expected = issue.claim;
  const kind = (value: string) => value.toLowerCase().replace(/[\s_-]+/g, "-");
  if (issue.propositions) {
    if (expected.subject.path !== actual.subject.path ||
        ![expected.subject.symbol, `${expected.subject.path}#${expected.subject.symbol}`].includes(actual.subject.symbol)) return false;
    // Unknown issue kinds have an open claim schema. Do not require a reviewer to
    // guess a private key name, or give credit merely for naming a bug category.
    // A proposed correction/expected result is not an assertion about what happens.
    // Keep trigger/cause/effect evidence in the claim; exclude comparison targets.
    if (["stale-comment", "unused-private-function", "missing-return-property"].includes(kind(actual.kind))) return false;
    const { clauses, uncertain } = assertedClauses(actual);
    const facts = issue.propositions.map(p => new RegExp(p.pattern, "i"));
    const supported = facts.filter(p => clauses.some(c => p.test(c.asserted)));
    const denial = facts.some(p => clauses.some(c => c.denied && p.test(c.unscoped) && !p.test(c.asserted)));
    const contrary = issue.contrary?.some(pattern => clauses.some(c => new RegExp(pattern, "i").test(c.asserted)));
    if (supported.length === facts.length && facts.length > 0) return uncertain || denial || contrary ? "ambiguous" : true;
    // Missing facts, classification-only prose, an inverted allegation, and
    // an explicit denial are misses. Only a complete candidate with ambiguous
    // direction or conflicting factual assertions is eligible for adjudication.
    return false;
  }
  if (kind(expected.kind) !== kind(actual.kind)) return false;
  const facts: Finding["claim"] = { ...actual, kind: expected.kind };
  if (typeof expected.callee === "string" && typeof actual.callee === "string" && actual.callee.endsWith("#" + expected.callee) &&
      actual.callee === qualifiedCallee(issue, program())) facts.callee = expected.callee;
  return includesFacts(expected, facts);
}

function uniqueSpan(lines: string[], text: string) {
  const width = text.trim().split("\n").length;
  let span: { start: number; end: number } | undefined;
  for (let i = 0; i + width <= lines.length; i++) {
    if (lines.slice(i, i + width).join("\n").trim() !== text.trim()) continue;
    if (span) return undefined;
    span = { start: i + 1, end: i + width };
  }
  return span;
}

// Permit surrounding syntax (function signature/braces, a test callback, etc.), not a
// dump of adjacent statements. Each enclosed leaf statement must support a matched anchor.
function focusedContext(source: string, cite: Finding["evidence"][number], spans: { start: number; end: number }[],
  anchors: Anchor[], program: () => ts.Program) {
  if (spans.some(s => s.start === cite.start && s.end === cite.end)) return true;
  if (!/\.[cm]?[jt]sx?$/.test(cite.path)) return false;
  const file = program().getSourceFile("/" + cite.path) ?? ts.createSourceFile(cite.path, source, ts.ScriptTarget.Latest, true);
  const line = (pos: number) => file.getLineAndCharacterOfPosition(pos).line + 1;
  const overlaps = (start: number, end: number) => spans.some(s => s.start <= end && s.end >= start);
  // An import alongside an assertion can be evidence of *which* function the test calls.
  // Require every imported name to be used in an anchor and resolve to an anchored declaration.
  const bound = new Set<ts.Symbol>();
  const checker = program().getTypeChecker();
  function collect(n: ts.Node) {
    if (ts.isIdentifier(n) && overlaps(lineOf(n), lineOf(n))) {
      const sym = checker.getSymbolAtLocation(n);
      if (sym && (sym.flags & ts.SymbolFlags.Alias)) {
        const decl = checker.getAliasedSymbol(sym).valueDeclaration;
        if (decl) {
          const target = decl.getSourceFile(), lines = target.text.split("\n");
          if (anchors.some(a => {
            if ("/" + a.path !== target.fileName) return false;
            const span = uniqueSpan(lines, a.text);
            return span && span.start >= lineOf(decl) && span.end <= target.getLineAndCharacterOfPosition(decl.end - 1).line + 1;
          })) bound.add(sym);
        }
      }
    }
    n.forEachChild(collect);
  }
  file.forEachChild(collect);
  let relevant = true;
  function visit(n: ts.Node): boolean {
    let hasStatement = false;
    n.forEachChild(child => { if (visit(child)) hasStatement = true; });
    if (!ts.isStatement(n)) return hasStatement;
    const start = line(n.getStart(file)), end = line(n.end - 1);
    if (!hasStatement && start <= cite.end && end >= cite.start &&
        !overlaps(start, end)) {
      const bindings = ts.isImportDeclaration(n) && n.importClause && !n.importClause.name && n.importClause.namedBindings;
      if (!bindings || !ts.isNamedImports(bindings) || !bindings.elements.length ||
          !bindings.elements.every(e => bound.has(checker.getSymbolAtLocation(e.name)!))) relevant = false;
    }
    return true;
  }
  file.forEachChild(n => { visit(n); });
  return relevant;
}

export function grounded(anchors: Anchor[], finding: Finding, observation: Observation, program = recordedProgram(observation)) {
  const supported = new Set<number>();
  for (const cite of finding.evidence) {
    const source = observation.sources[cite.path];
    if (typeof source !== "string" || cite.revision !== observation.revision) return false;
    const lines = source.split("\n");
    if (!Number.isInteger(cite.start) || !Number.isInteger(cite.end) || cite.start < 1 ||
        cite.end < cite.start || cite.end > lines.length) return false;
    const excerpt = lines.slice(cite.start - 1, cite.end).join("\n");
    if (excerpt !== cite.excerpt) return false;
    const matches = anchors.flatMap((a, index) => {
      if (a.path !== cite.path) return [];
      const span = uniqueSpan(lines, a.text);
      return span && span.start >= cite.start && span.end <= cite.end ? [{ ...span, index }] : [];
    });
    if (!matches.length || !focusedContext(source, cite, matches, anchors, program)) return false;
    for (const match of matches) supported.add(match.index);
  }
  return supported.size === anchors.length;
}

export function score(label: Label, obs: Observation) {
  const needsAdjudication: { issueId: string; findingKey: string }[] = [];
  const result = {
    incomplete: obs.run.status !== "completed" || obs.run.check !== label.check ||
      obs.run.revision !== obs.revision || !obs.run.examined.length ||
      (obs.contractTest !== undefined && obs.contractTest.status !== 0) ||
      label.requiredReads?.some(path => !obs.run.examined.some(e => e.path === path)) === true ||
      label.issues.some(i => !obs.run.examined.some(e => e.path === i.claim.subject.path)),
    hits: [] as string[], grounded: [] as string[], missed: [] as string[],
    duplicates: [] as string[], falseAlarms: [] as string[], unsupported: [] as string[],
    unjudged: [] as string[],
    ...(label.issues.some(i => i.propositions) ? { needsAdjudication } : {}),
  };
  if (result.incomplete) return result;
  const used = new Set<number>();
  const program = recordedProgram(obs);
  for (const issue of label.issues) {
    const candidates = obs.findings.map((f, index) => ({ f, index }))
      .filter(({ index }) => !used.has(index))
      .map(m => ({ ...m, verdict: matchesClaim(issue, m.f.claim, program) }));
    const pending = candidates.filter(m => m.verdict === "ambiguous");
    for (const { f, index } of pending) {
      needsAdjudication.push({ issueId: issue.id, findingKey: f.key });
      used.add(index);
    }
    const matches = candidates.filter(m => m.verdict === true)
      .map(m => ({ ...m, grounded: grounded(issue.anchors, m.f, obs, program) }))
      .sort((a, b) => Number(b.grounded) - Number(a.grounded));
    if (!matches.length) { if (!pending.length) result.missed.push(issue.id); continue; }
    result.hits.push(issue.id);
    if (matches[0].grounded) result.grounded.push(issue.id);
    for (const [rank, m] of matches.entries()) {
      used.add(m.index);
      if (rank) result.duplicates.push(m.f.key);
      if (!m.grounded) result.unsupported.push(m.f.key);
    }
  }
  for (const [i, f] of obs.findings.entries()) {
    if (!used.has(i)) {
      if (label.labeling === "partial") result.unjudged.push(f.key);
      else result.falseAlarms.push(f.key);
    }
  }
  return result;
}
