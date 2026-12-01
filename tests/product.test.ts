import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readHistory } from "../evals/history.ts";

test("the product trial discovers all case directories and grounds findings through the worker API", () => {
  const directory = mkdtempSync(join(tmpdir(), "crawler-eval-"));
  try {
    const out = join(directory, "history.jsonl");
    execFileSync(process.execPath, ["evals/run.ts", "--out", out]);
    const rows = readHistory(out);
    assert.ok(rows.some(row => row.label.issues.length));
    assert.ok(rows.some(row => !row.label.issues.length && row.label.labeling === "exhaustive"));
    for (const row of rows) {
      assert.equal(row.contractTest.status, 0);
      assert.equal(row.run.status, "completed");
      assert.deepEqual(row.score.grounded, row.label.issues.map(i => i.id));
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
