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
