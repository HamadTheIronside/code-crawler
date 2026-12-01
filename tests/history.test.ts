import test from "node:test";
import assert from "node:assert/strict";
import { compare, type RecordV1 } from "../evals/history.ts";
import type { Finding } from "../packages/plugin-api/index.ts";

const finding = (name: string): Finding => ({ key: name, summary: name, tags: [], evidence: [],
  claim: { kind: "bug", subject: { path: "module.ts", symbol: name } } });
function row(keys: string[]): RecordV1 {
  return { schemaVersion: 1, phase: "trial", caseId: "switch", revision: "pinned", build: "build",
    toolVersions: {}, scorerVersion: "1", model: null, promptVersion: null,
    contractTest: { files: [], status: 0, output: "" }, sources: {},
    label: { schemaVersion: 1, testFiles: [], localOnly: true, labelVersion: "1", labeling: "exhaustive", check: "inspect",
      issues: ["first", "second"].map(id => ({ id, claim: finding(id).claim, anchors: [] })) },
    run: { id: "run", repo: "repo", revision: "pinned", check: "inspect", checkVersion: "0", status: "completed",
      examined: [{ path: "module.ts", detail: "Read" }], diagnostics: [] },
    findings: keys.map(finding), score: { hits: [], grounded: [], incomplete: false, unsupported: [], unjudged: [],
      falseAlarms: [], missed: [], duplicates: [] } };
}
test("equal totals still name the lost hit and new false alarm under a common rubric", () => {
  const [diff] = compare([row(["first", "previous noise"])], [row(["second", "new noise"])]);
  assert.deepEqual(diff.lostHits, ["first"]);
  assert.deepEqual(diff.newFalseAlarms, ["new noise"]);
  assert.deepEqual(diff.gainedHits, ["second"]);
});
test("changed labels and incomplete inspections cannot claim gains; tool changes are visible", () => {
  const a = row(["first"]), b = row(["first"]);
  b.label.labelVersion = "2";
  assert.equal(compare([a], [b])[0].status, "non-comparable");
  b.label = a.label; b.model = "different"; b.run.status = "incomplete";
  const diff = compare([a], [b])[0];
  assert.equal(diff.status, "incomplete");
  assert.deepEqual(diff.changed, ["model"]);
});
