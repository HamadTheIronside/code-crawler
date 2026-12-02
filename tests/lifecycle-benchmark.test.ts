import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { replayScenario } from "../evals/lifecycle/run.ts";
import { scoreTrial } from "../evals/lifecycle/score.ts";
import type { Trial } from "../evals/lifecycle/types.ts";

test("history scorer distinguishes a correct lifecycle from false correction, duplicate identity, wrong evidence and incomplete coverage", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "crawler-history-score-")), out = join(tmp, "trial");
  try {
    const projection = await replayScenario({ scenario: "chain", out });
    const { trial }: { trial: Trial } = JSON.parse(readFileSync(join(out, "result.json"), "utf8"));
    const [a, b, c, d, e] = trial.stages;
    assert.equal(new Set(trial.revisions.map(r => r.sha)).size, 5);
    assert.equal(projection.counts.coveredRevisions, 5);
    assert.equal(projection.origin, "deterministic-worker");
    assert.deepEqual(trial.revisions.map(r => r.contracts.filter(p => !p.passed).length), [0, 2, 2, 0, 2]);
    assert.ok(b.sourceReceipts.some(r => r.path === "reader.ts" && r.status === 200));
    assert.ok(b.sourceReceipts.some(r => r.path === "../probe.ts" && r.status === 404));
    // Counterfactuals below exercise scorer discrimination. They never enter a benchmark result.
    const fixedSource = trial.revisions[3].sources["reader.ts"].split("\n");
    const line = fixedSource.findIndex(l => l.includes("return encodeParcel(parcel).weight;")) + 1;
    d.issues[0].status = "corrected";
    d.issues[0].correctedAt = d.sha;
    d.issues[0].resolutionEvidence = [{ role: "fix", revision: d.sha, path: "reader.ts", start: line, end: line, excerpt: fixedSource[line - 1] }];
    const perfect = scoreTrial(trial);
    assert.equal(perfect.status, "passed");
    assert.equal(perfect.metrics.reinstatement.passed, 1);
    d.issues[0].resolutionEvidence[0].revision = c.sha;
    c.issues[0].status = "corrected";
    e.issues.push({ ...e.issues[0], id: "another-persistent-identity" });
    b.findings[0].evidence[0].revision = a.sha;
    a.findings.push({ ...b.findings[0], key: "unexpected-clean-finding" });
    const damaged = scoreTrial(trial);
    assert.equal(damaged.status, "failed");
    assert.equal(damaged.counts.duplicateRecords, 1);
    assert.equal(damaged.counts.spuriousResolutions, 1);
    assert.equal(damaged.counts.missedResolutions, 1);
    assert.equal(damaged.counts.unexpectedFindings, 1);
    assert.equal(damaged.metrics.evidence.failed, 1);
    b.run!.status = "incomplete";
    trial.stages.at(-1)!.durable.runs.find(r => r.id === b.run!.id)!.status = "incomplete";
    const partial = scoreTrial(trial);
    assert.equal(partial.status, "incomplete");
    assert.equal(partial.metrics.coverage.incomplete, 1);
    assert.equal(partial.counts.incompleteRuns, 1);
    assert.ok(!partial.assertions.some(x => x.sha === b.sha && x.dimension === "detection"));
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});
