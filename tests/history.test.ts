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
  assert.equal(diff.status, "comparable");
  assert.deepEqual(diff.lostHits, ["first"]);
  assert.deepEqual(diff.newFalseAlarms, ["new noise"]);
  assert.deepEqual(diff.gainedHits, ["second"]);
});

test("controlled profile histories compare only matched cases and distinguish unknown effort or usage from zero", () => {
  const profiled = (effort: string, tokens: number | null) => {
    const r = row(effort === "high" ? ["first"] : []);
    r.profile = { name: `synthetic-${effort}`, provider: "test", model: "script", effort };
    r.model = "test/script";
    r.run.agent = { runtime: "pi", elapsedMs: 120, turns: [{ provider: "test", model: "script", responseModel: null,
      requestedEffort: effort, effort, tokens }] };
    return r;
  };
  const low = profiled("low", null), high = profiled("high", 0);
  const only = { ...high, caseId: "separate control", label: { ...high.label, issues: [] } };
  const [unmatched, delta] = compare([low], [only, high], "profiles");
  assert.equal(unmatched.status, "non-comparable");
  assert.equal(unmatched.left, null);
  assert.equal(unmatched.right?.cleanControl, true);
  assert.deepEqual(unmatched.right?.score.falseAlarms, ["first"]);
  assert.equal(delta.status, "comparable");
  assert.deepEqual(delta.gainedHits, ["first"]);
  assert.equal(delta.left?.tokens, null);
  assert.equal(delta.right?.tokens, 0);
  assert.equal(delta.left?.elapsedMs, 120);
  assert.equal(compare([low], [high], "builds")[0].status, "non-comparable");
  const other = structuredClone(low);
  other.profile!.provider = "another-endpoint";
  other.profile!.model = "another-model";
  other.run.agent!.turns[0].provider = other.profile!.provider;
  other.run.agent!.turns[0].model = other.profile!.model;
  other.model = "another-endpoint/another-model";
  const [acrossModels] = compare([low], [other], "profiles");
  assert.equal(acrossModels.status, "comparable");
  assert.equal(acrossModels.right?.effectiveModel, other.model);
  other.profile!.model = "not-actually-used";
  assert.equal(compare([low], [other], "profiles")[0].status, "non-comparable");
  for (const change of [{ build: "other" }, { scorerVersion: "other" }, { revision: "other" }])
    assert.equal(compare([low], [{ ...high, ...change }], "profiles")[0].status, "non-comparable");
  high.run.agent!.turns[0].effort = "low"; // Both aliases resolved to the same native setting.
  assert.equal(compare([low], [high], "profiles")[0].status, "non-comparable");
  high.run.agent!.turns[0].effort = null;
  assert.equal(compare([low], [high], "profiles")[0].right?.effortState, "unknown");
  high.run.status = "incomplete";
  high.run.agent!.unsupportedEffort = "high";
  const [incomplete] = compare([low], [high], "profiles");
  assert.equal(incomplete.status, "incomplete");
  assert.equal(incomplete.right?.effortState, "unsupported");
  assert.deepEqual(incomplete.right?.score.missed, []);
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
