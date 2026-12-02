import { arr, compile, int, num, obj, opt, str, type Static } from "@earendil-works/pi-schema";
import { createHash } from "node:crypto";
import type { Inspection, Snapshot } from "../plugin-api/index.ts";
import { skillFactKey } from "./skill-identity.ts";

const text = str({ minLength: 1 });
const evidence = arr(obj({
  role: text, path: text, start: int({ minimum: 1 }), end: int({ minimum: 1 }),
}), { minItems: 1, description: "Exact one-based inclusive spans in committed files you have read." });

export const reportSchema = obj({
  findings: arr(obj({
    key: text, summary: text, tags: arr(text),
    claim: obj({
      kind: str({ minLength: 1, description: "Use the crawler's existing kinds where applicable: stale-comment, missing-return-property, unused-private-function. Other specific kinds are allowed." }),
      subject: obj({ path: text, symbol: text }),
      documented: opt(obj({ unit: text, value: num() }, { description: "For a numerical policy, the rule as documented, with its unit (e.g. percent)." })),
      example: opt(obj({ input: num(), documentedResult: num(), implementedResult: num() },
        { description: "For a numerical discrepancy, evaluate both rules at the same concrete input from source or tests." })),
      promised: opt(str({ description: "For non-numeric stale comments, the documented behavior." })),
      actual: opt(str({ description: "For non-numeric stale comments, the behavior supported by code and intent." })),
      callee: opt(str({ description: "For a missing return property, the called symbol." })),
      property: opt(str({ description: "For a missing return property, the field the caller reads." })),
    }, { open: true, description: "Assert the distinguishing facts here; include unknown kinds' facts as additional properties." }),
    evidence,
  })),
  diagnostics: arr(text, { description: "Unresolved questions and coverage gaps, as strings." }),
  interpretations: opt(arr(obj({ feature: text, text, evidence }))),
});
type Report = Static<typeof reportSchema>;
const validator = compile(reportSchema);

// Pi normally coerces tool arguments. Check the original before that step.
export function strictReport(value: unknown): Report {
  if (!validator.check(value)) throw new Error(validator.errors(value).map(e => `${e.path}: ${e.message}`).join("; "));
  for (const { key, claim } of value.findings) {
    const kind = claim.kind.toLowerCase().replace(/[\s_-]+/g, "-");
    if (kind === "stale-comment" && !(claim.documented && claim.example) &&
        (claim.documented || claim.example || !claim.promised?.trim() || !claim.actual?.trim()))
      throw new Error(`${key}: provide documented and example for a numeric rule, or promised and actual for a non-numeric contradiction`);
    if (kind === "missing-return-property" && !(claim.callee?.trim() && claim.property?.trim()))
      throw new Error(`${key}: identify the callee and the missing property in the structured claim`);
  }
  return value;
}

export function sourceLines(text: string) {
  return text === "" ? [] : text.replace(/\n$/, "").split("\n");
}

// For a skill, anchor issue identity in the cited passage, not a model's
// spelling of a key or absolute line number. Distinguish repeated passages.
function passageKey(snapshot: Snapshot, claim: Report["findings"][number]["claim"], citations: ReturnType<typeof groundedSpans>) {
  const inSubject = citations.filter(c => c.path === claim.subject.path);
  const [anchor] = (inSubject.length ? inSubject : [...citations]).sort((a, b) =>
    (a.end - a.start) - (b.end - b.start) || a.path.localeCompare(b.path) || a.start - b.start);
  const preceding = sourceLines(snapshot.read(anchor.path)).slice(0, anchor.start - 1);
  const passage = anchor.excerpt.split("\n");
  let ordinal = 0;
  for (let i = 0; i < preceding.length; i++) {
    if (preceding[i] === passage[0] && passage.every((line, j) => line === preceding[i + j])) ordinal++;
  }
  return createHash("sha256").update(JSON.stringify([claim.kind.toLowerCase().replace(/[\s_-]+/g, "-"),
    claim.subject.path, claim.subject.symbol, anchor.path, anchor.excerpt, ordinal])).digest("hex");
}

function groundedSpans(spans: Static<typeof evidence>, snapshot: Snapshot, requireRead: (path: string) => void) {
  return spans.map(c => {
    requireRead(c.path);
    const lines = sourceLines(snapshot.read(c.path));
    if (c.end < c.start || c.end > lines.length)
      throw new Error(`Invalid range ${c.start}-${c.end} in ${c.path} (${lines.length} lines)`);
    return { ...c, revision: snapshot.revision, excerpt: lines.slice(c.start - 1, c.end).join("\n") };
  });
}

export function inspection(value: unknown, snapshot: Snapshot, examined: Set<string>, check = "pi-review"): Inspection {
  const report = strictReport(value);
  function requireRead(path: string) {
    if (!examined.has(path)) throw new Error(`Read ${path} with read_source before submitting it as evidence`);
  }
  if (!examined.size) throw new Error("Read committed source before submitting a review, even with no findings");
  const keys = new Set<string>();
  const skillPassages = new Map<string, string>();
  const findings = report.findings.map(f => {
    requireRead(f.claim.subject.path);
    const evidence = groundedSpans(f.evidence, snapshot, requireRead);
    let key = `${check}:${f.key}`;
    if (check !== "pi-review") {
      const passage = passageKey(snapshot, f.claim, evidence);
      key = skillFactKey(check, passage, f.claim);
      skillPassages.set(key, passage);
    }
    if (keys.has(key)) throw new Error(`Duplicate finding: ${f.key}`);
    keys.add(key);
    return { ...f, key, evidence };
  });
  const interpretations = report.interpretations?.map(i => ({
    ...i, basis: "pi" as const, status: "Verified" as const, evidence: groundedSpans(i.evidence, snapshot, requireRead),
  }));
  return { status: "completed", findings, interpretations, diagnostics: report.diagnostics,
    ...(skillPassages.size ? { skillPassages } : {}),
    examined: [...examined].map(path => ({ path, detail: "Read committed source" })) };
}
