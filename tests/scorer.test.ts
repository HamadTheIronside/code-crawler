import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { score, type Label, type Observation } from "../evals/score.ts";
import type { Finding } from "../packages/plugin-api/index.ts";

const root = new URL("../evals/cases/fee-policy/", import.meta.url);
const label: Label = JSON.parse(readFileSync(new URL("case.json", root), "utf8"));
const issue = label.issues[0];
const revision = "a".repeat(40);
const sources = Object.fromEntries(issue.anchors.map(a => [a.path,
  "\n" + readFileSync(new URL(`snapshot/${a.path}`, root), "utf8")]));
const obs: Observation = { revision, sources, findings: [], run: {
  id: "run", repo: "repo", revision, check: label.check, checkVersion: "1",
  status: "completed", examined: [{ path: "pricing.ts", symbol: "fee", detail: "inspected" }], diagnostics: [],
} };
function report(): Finding {
  return { key: "fee-doc", summary: "The rate in the docstring disagrees with checkout’s flat fee.",
    claim: structuredClone(issue.claim), tags: [], evidence: issue.anchors.map(a => {
      const lines = sources[a.path].split("\n");
      const line = lines.findIndex(s => s.trim() === a.text) + 1;
      return { role: a.role, path: a.path, revision, start: line, end: line, excerpt: lines[line - 1] };
    }) };
}
test("empty completed inspection misses the issue; incomplete work is not a miss", () => {
  assert.deepEqual(score(label, obs).missed, [issue.id]);
  const result = score(label, { ...obs, run: { ...obs.run, status: "incomplete" } });
  assert.ok(result.incomplete);
  assert.deepEqual(result.missed, []);
});
test("wrong allegation or wrong subject is a miss and a false alarm", () => {
  for (const change of [(f: Finding) => f.claim.kind = "implementation-bug",
    (f: Finding) => f.claim.subject.symbol = "total"]) {
    const f = report(); change(f);
    const result = score(label, { ...obs, findings: [f] });
    assert.deepEqual(result.grounded, []);
    assert.deepEqual(result.missed, [issue.id]);
    assert.deepEqual(result.falseAlarms, [f.key]);
  }
});
test("grounded paraphrase survives shifted lines; duplicates cannot earn another hit", () => {
  const f = report();
  const result = score(label, { ...obs, findings: [f, report()] });
  assert.deepEqual(result.grounded, [issue.id]);
  assert.deepEqual(result.hits, [issue.id]);
  assert.deepEqual(result.duplicates, [f.key]);
});
test("equivalent structured facts and focused enclosing spans ground regardless of display-role wording", () => {
  const f = report();
  f.claim.kind = "stale_comment";
  f.claim = { ...f.claim, explanation: "The test agrees with the constant." };
  const expand = (index: number, before: number, after: number) => {
    const c = f.evidence[index];
    c.start -= before; c.end += after; c.role = "support for the diagnosis";
    c.excerpt = sources[c.path].split("\n").slice(c.start - 1, c.end).join("\n");
  };
  expand(0, 0, 0); expand(1, 1, 1); expand(2, 1, 1);
  assert.deepEqual(score(label, { ...obs, findings: [f] }).grounded, [issue.id]);
  // An unrelated genuine import outside the test is not a focused expansion.
  expand(2, f.evidence[2].start - 2, 0);
  const wide = score(label, { ...obs, findings: [f] });
  assert.deepEqual(wide.hits, [issue.id]); assert.deepEqual(wide.unsupported, [f.key]);
});
test("wrong, swapped or missing quantitative facts do not match, even with correct numbers in citations", () => {
  for (const example of [{ input: 10000, documentedResult: 201, implementedResult: 500 },
    { input: 10000, documentedResult: 500, implementedResult: 200 }, { input: 10000, implementedResult: 500 }]) {
    const f = report();
    f.claim.example = example;
    f.summary = "The comment says 2%, while the function and its test return 500 for 10,000.";
    const result = score(label, { ...obs, findings: [f] });
    assert.deepEqual(result.hits, []); assert.deepEqual(result.missed, [issue.id]);
  }
});

test("a qualified callee must resolve at the labeled access, even if a different module exports the same name", () => {
  const subject = { path: "caller.ts", symbol: "use" };
  const claim = { kind: "missing-return-property", subject, callee: "make", property: "cost" };
  const access = "  return make().cost;";
  const inputs = { "caller.ts": `import { make } from "./value.ts";\nexport function use() {\n${access}\n}`,
    "value.ts": "export function make() { return {}; }", "other.ts": "export function make() { return {}; }" };
  const issue = { id: "absent", claim, anchors: [{ role: "access", path: subject.path, text: access }] };
  const check = (callee: string) => score({ ...label, issues: [issue] }, { ...obs, sources: inputs,
    run: { ...obs.run, examined: [{ ...subject, detail: "Read" }] }, findings: [{ ...report(), claim: { ...claim, callee } }] });
  assert.deepEqual(check("value.ts#make").hits, ["absent"]);
  assert.deepEqual(check("other.ts#make").hits, []);
});

test("a span may cover adjacent labeled statements and the import that binds an anchored call", () => {
  const subject = { path: "rule.ts", symbol: "level" };
  const code = "const limit = 8;\nexport function level() {\n  return limit;\n}";
  const test = 'import { level as reading } from "./rule.ts";\nassert.equal(reading(), 8);';
  const anchors = [{ role: "definition", path: "rule.ts", text: "const limit = 8;" },
    { role: "implementation", path: "rule.ts", text: "return limit;" },
    { role: "intent", path: "rule.test.ts", text: "assert.equal(reading(), 8);" }];
  const evidence = [{ path: "rule.ts", start: 1, end: 4, excerpt: code, revision, role: "rule" },
    { path: "rule.test.ts", start: 1, end: 2, excerpt: test, revision, role: "independent test" }];
  const f = { ...report(), claim: { kind: "bug", subject }, evidence };
  const check = (inputs: Observation["sources"]) => score({ ...label, issues: [{ id: "rule", claim: f.claim, anchors }] }, {
    ...obs, findings: [f], sources: inputs, run: { ...obs.run, examined: [{ ...subject, detail: "Read" }] } });
  const inputs = { "rule.ts": code, "rule.test.ts": test };
  assert.deepEqual(check(inputs).grounded, ["rule"]);
  inputs["rule.test.ts"] = test.replace("./rule.ts", "./unrelated.ts");
  evidence[1].excerpt = inputs["rule.test.ts"];
  assert.deepEqual(check(inputs).grounded, []);
});
test("wrong revision, irrelevant genuine line, or missing side fails evidence independently", () => {
  for (const change of [(f: Finding) => f.evidence[0].revision = "old",
    (f: Finding) => Object.assign(f.evidence[0], { start: 3, end: 3, excerpt: sources["pricing.ts"].split("\n")[2] }),
    ...issue.anchors.map((_, i) => (f: Finding) => f.evidence.splice(i, 1))]) {
    const f = report(); change(f);
    const result = score(label, { ...obs, findings: [f] });
    assert.deepEqual(result.hits, [issue.id]);
    assert.deepEqual(result.unsupported, [f.key]);
  }
});
test("a broad report does not match; novel findings in partial labels remain unjudged", () => {
  const f = report(); delete f.claim.example;
  assert.deepEqual(score(label, { ...obs, findings: [f] }).falseAlarms, [f.key]);
  assert.deepEqual(score({ ...label, labeling: "partial" }, { ...obs, findings: [f] }).unjudged, [f.key]);
});
test("one vague allegation cannot cover two issues; unexamined subjects and failed setup are incomplete", () => {
  const other = structuredClone(issue);
  other.id = "other-policy";
  other.claim.subject.symbol = "subtotal";
  const pair = { ...label, issues: [issue, other] };
  const f = report(); f.claim.subject.symbol = "*";
  assert.deepEqual(score(pair, { ...obs, findings: [f] }).missed, [issue.id, other.id]);
  assert.equal(score(label, { ...obs, contractTest: { status: 1 } }).incomplete, true);
  const run = { ...obs.run, examined: [{ path: "other.ts", detail: "Read a different module" }] };
  assert.equal(score(label, { ...obs, run }).incomplete, true);
});

test("a cross-package claim and citations are independent gates, even when both source files were read", () => {
  const base = new URL("../evals/cases/package-time/", import.meta.url);
  const label: Label = JSON.parse(readFileSync(new URL("case.json", base), "utf8"));
  const [issue] = label.issues;
  const sources = Object.fromEntries(label.requiredReads!.map(path =>
    [path, readFileSync(new URL("snapshot/" + path, base), "utf8")]));
  const run = { ...obs.run, check: label.check, examined: label.requiredReads!.map(path => ({ path, detail: "Read" })) };
  const diagnosis = "Policy seconds are passed as milliseconds to the timer, so jobs run too soon.";
  const evidence = issue.anchors.map(a => {
    const lines = sources[a.path].split("\n");
    const start = lines.findIndex(line => line.trim() === a.text.trim()) + 1;
    return { role: a.role, revision, path: a.path, start, end: start, excerpt: lines[start - 1] };
  });
  const finding: Finding = { key: "timer", tags: [], summary: diagnosis, evidence,
    claim: { kind: "timer-duration-mismatch", subject: issue.claim.subject, actual: diagnosis } };
  const evaluate = (f: Finding) => score(label, { revision, run, sources, findings: [f] });
  assert.deepEqual(evaluate(finding).grounded, [issue.id]);
  for (const [index] of evidence.entries()) {
    const result = evaluate({ ...finding, evidence: evidence.filter((_, n) => n !== index) });
    assert.deepEqual(result.hits, [issue.id]);
    assert.deepEqual(result.unsupported, ["timer"]);
  }
  for (const actual of ["The timer is wrong", "Jobs run too soon.",
    "Milliseconds are passed to a timer taking seconds, so jobs run too soon."]) {
    const result = evaluate({ ...finding, claim: { ...finding.claim, expected: diagnosis, actual } });
    assert.deepEqual(result.missed, [issue.id]);
    assert.deepEqual(result.falseAlarms, ["timer"]);
  }
  const partial = { ...run, examined: run.examined.slice(0, 1) };
  for (const issues of [label.issues, []]) {
    const result = score({ ...label, issues }, { revision, sources, run: partial, findings: [] });
    assert.equal(result.incomplete, true);
    assert.deepEqual(result.missed, []);
  }
});

test("direction, omission, ambiguity, duplicates and clean controls with identical lock citations", () => {
  const base = new URL("../evals/cases/lock-cleanup/", import.meta.url);
  const label: Label = JSON.parse(readFileSync(new URL("case.json", base), "utf8"));
  const [issue] = label.issues;
  const path = issue.claim.subject.path;
  const lines = readFileSync(new URL("snapshot/" + path, base), "utf8").split("\n");
  const run = { ...obs.run, check: label.check, examined: [{ path, detail: "Read" }] };
  const evidence = issue.anchors.map(a => {
    const start = lines.findIndex(line => line.trim() === a.text.split("\n")[0]) + 1;
    const end = start + a.text.split("\n").length - 1;
    return { role: a.role, revision, path, start, end, excerpt: lines.slice(start - 1, end).join("\n") };
  });
  const finding = (key: string, actual: string): Finding => ({ key, tags: [], evidence, summary: "Check export",
    claim: { kind: "lock-leak", subject: issue.claim.subject, actual } });
  const positive = finding("a", "When write rejects, the retry does not release the lock.");
  const denial = finding("b", "When write rejects, the lock never remains active and later exports are not blocked.");
  const unclear = finding("c", "Unclear whether the lock remains active when write rejects.");
  const evaluate = (findings: Finding[], current = label) => score(current,
    { revision, run, sources: { [path]: lines.join("\n") }, findings });
  assert.deepEqual(evaluate([positive]).grounded, [issue.id]);
  assert.deepEqual(evaluate([denial]).missed, [issue.id]);
  assert.deepEqual(evaluate([denial]).falseAlarms, ["b"]);
  const complement = finding("e", "It is false that the lock remains active when write rejects.");
  assert.deepEqual(evaluate([complement]).missed, [issue.id]);
  assert.deepEqual(evaluate([complement]).needsAdjudication, []);
  const pending = evaluate([unclear]);
  assert.deepEqual(pending.needsAdjudication, [{ issueId: issue.id, findingKey: "c" }]);
  assert.deepEqual([pending.hits, pending.missed, pending.falseAlarms], [[], [], []]);
  assert.equal(pending.incomplete, false);
  for (const text of ["There's a lock bug.", "The lock remains active.", "The write rejects."]) {
    const incompleteClaim = evaluate([finding("d", text)]);
    assert.deepEqual(incompleteClaim.missed, [issue.id]);
    assert.deepEqual(incompleteClaim.needsAdjudication, []);
  }
  const mixed = evaluate([unclear, positive, { ...positive, key: "another" }]);
  assert.deepEqual(mixed.hits, [issue.id]);
  assert.deepEqual(mixed.grounded, [issue.id]);
  assert.deepEqual(mixed.duplicates, ["another"]);
  assert.deepEqual(mixed.needsAdjudication, pending.needsAdjudication);
  assert.deepEqual(evaluate([unclear], { ...label, issues: [] }).falseAlarms, ["c"]);
});
