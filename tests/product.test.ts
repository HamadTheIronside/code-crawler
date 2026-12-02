import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readHistory } from "../evals/history.ts";

test("the worker settles every snapshot and grounds the deterministic checks' original cases", () => {
  const directory = mkdtempSync(join(tmpdir(), "crawler-eval-"));
  try {
    const out = join(directory, "history.jsonl");
    const trial = spawnSync(process.execPath, ["evals/run.ts", "--out", out], { encoding: "utf8" });
    assert.ifError(trial.error);
    assert.ok(trial.status === 0 || trial.status === 1, trial.stderr);
    const rows = readHistory(out);
    const cases = readdirSync("evals/cases", { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name);
    assert.deepEqual(rows.map(row => row.caseId).sort(), cases.sort());
    for (const row of rows) {
      assert.equal(row.contractTest.status, 0, row.caseId);
      assert.equal(row.run.status, "completed", row.caseId);
      assert.equal(row.score.incomplete, false, row.caseId);
    }

    // Benchmark quality failures set exit 1 after the runner has written all observations.
    const qualityFailure = rows.some(({ score }) => score.missed.length || score.falseAlarms.length ||
      score.duplicates.length || score.unsupported.length || score.needsAdjudication?.length);
    assert.equal(trial.status, qualityFailure ? 1 : 0, trial.stderr);

    const expected = {
      "fee-policy": ["stale-fee-policy"], "fee-clean": [],
      "named-charge": ["stale-handling-policy"], "named-clean": [],
      "unused-route": ["unused-private-old-status"], "route-clean": [],
      "return-contract": ["caller-uses-removed-amount"], "return-clean": [],
    };
    for (const [id, issues] of Object.entries(expected)) {
      const row = rows.find(row => row.caseId === id);
      assert.ok(row, id);
      assert.equal(row.label.labeling, "exhaustive", id);
      assert.deepEqual(row.label.issues.map(issue => issue.id), issues, id);
      assert.deepEqual(row.score.grounded, issues, id);
      assert.equal(row.findings.length, issues.length, id);
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
