import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { score } from "../score.ts";
import { caseDirectory, digest, readJSON } from "./freeze.mjs";

export const cellDir = (root, profile, id) => join(root, "snapshots", profile.id, id);
export function attempts(dir) {
  return existsSync(dir) ? readdirSync(dir).filter(id => /^\d+$/.test(id)).map(Number).sort((a,b) => a-b) : [];
}

export function summarizeRecord(row, unit, profile, build, runtimeFailure = null) {
  assert.equal(row.caseId, unit.id);
  assert.equal(row.revision, unit.revision);
  assert.equal(row.run.revision, unit.revision);
  assert.equal(row.build, build.crawler);
  assert.equal(row.corpusVersion, build.corpusVersion);
  assert.equal(row.scorerVersion, build.scorerVersion);
  assert.equal(row.promptVersion, build.promptVersion);
  assert.equal(row.profile.effort, profile.requestedEffort);
  assert.equal(row.profile.model, profile.model);
  assert.equal(row.profile.provider, profile.provider);
  assert.equal(row.toolVersions.git, build.tools.git);
  assert.equal(row.toolVersions.node, build.tools.node);
  assert.equal(row.toolVersions.typescript, build.tools.typescript);
  const turns = row.run.agent?.turns ?? [];
  const tokens = turns.length && turns.every(t => Number.isSafeInteger(t.tokens) && t.tokens >= 0)
    ? turns.reduce((n, t) => n + t.tokens, 0) : null;
  const elapsedMs = row.run.agent?.elapsedMs ?? null;
  const verified = turns.length > 0 && turns.every(t => t.provider === profile.provider && t.model === profile.model &&
    (t.responseModel === null || t.responseModel === profile.model) && t.requestedEffort === profile.requestedEffort && t.effort === profile.effort);
  let status = "completed", reason = null;
  if (row.run.agent?.unsupportedEffort) { status = "unsupported"; reason = "effort-rejected"; }
  else if (runtimeFailure) { status = "failed"; reason = runtimeFailure; }
  else if (row.run.status !== "completed") { status = "incomplete"; reason = "review-not-accepted"; }
  else if (!verified) { status = "unverified"; reason = "route-not-confirmed"; }
  else if (row.contractTest.status !== 0) { status = "failed"; reason = "oracle-failure"; }
  else if (row.score.incomplete) { status = "incomplete"; reason = "insufficient-examination"; }
  else if (row.score.needsAdjudication?.length) { status = "pending"; reason = "claim-needs-adjudication"; }
  const ok = status === "completed";
  const seen = new Set(turns.map(t => t.responseModel ?? null));
  // A single case can contain several issues. An undecided issue does not erase
  // independently established findings in the same worker report.
  const decided = ok || status === "pending";
  const issueIds = new Set(row.label.issues.map(i => i.id));
  const findingKeys = new Set(row.findings.map(f => f.key));
  const candidates = (row.score.needsAdjudication ?? []).map(({ issueId, findingKey }) => {
    assert(issueIds.has(issueId) && findingKeys.has(findingKey));
    return { issueId, findingKeyDigest: digest(findingKey) };
  });
  const automated = decided ? { hits: row.score.hits, grounded: row.score.grounded, missed: row.score.missed,
    falseAlarms: row.score.falseAlarms.length, duplicates: row.score.duplicates.length, pending: candidates } : null;
  assert(!automated || [...automated.hits, ...automated.grounded, ...automated.missed].every(id => issueIds.has(id)));
  return { status, reason, detected: ok ? row.score.hits.length : null, supported: ok ? row.score.grounded.length : null,
    flagged: ok && unit.kind === "control" ? row.findings.length > 0 : null, findings: ok ? row.findings.length : null,
    falseAlarms: ok ? row.score.falseAlarms.length : null, duplicates: ok ? row.score.duplicates.length : null,
    unjudged: ok ? row.score.unjudged.length : null, observedEffort: verified ? profile.effort : null,
    responseModel: seen.size === 1 && seen.has(profile.model) ? profile.model : null,
    workerCompleted: row.run.status === "completed", automated, pendingClaims: candidates.length,
    elapsedMs, tokens, turns: turns.length };
}

const reasons = new Set(["authentication", "rejected-selection", "transport", "rate-limit", "provider-error",
  "child-exit", "interrupted", "runner-failure"]);
export function readAttempt(dir, unit, profile, build, rescore = false) {
  const file = join(dir, "record.json"), failureFile = join(dir, "failure.json");
  const failure = existsSync(failureFile) ? readJSON(failureFile).reason : null;
  if (failure) assert(reasons.has(failure));
  if (existsSync(file)) {
    const raw = readFileSync(file);
    const row = JSON.parse(raw);
    const expected = readFileSync(join(caseDirectory, unit.id, "case.json"));
    assert.equal(digest(expected), unit.labelDigest);
    assert.deepEqual(row.label, JSON.parse(expected));
    if (rescore) assert.deepEqual(row.score, score({ ...row.label, check: "pi-review" }, row), "Saved score differs from pinned rescore");
    return { ...summarizeRecord(row, unit, profile, build, failure), recordDigest: digest(raw) };
  }
  return { status: failure ? "failed" : "incomplete", reason: failure || "interrupted", elapsedMs: null, tokens: null,
    observedEffort: null, responseModel: null, detected: null, supported: null, flagged: null, recordDigest: null };
}

const median = values => {
  if (!values.length) return null;
  const sorted = values.slice().sort((a,b) => a-b), mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
export function publicSnapshot(plan, root) {
  return { ...plan, profiles: plan.profiles.map(profile => {
    const trials = plan.cases.map(unit => {
      const dir = cellDir(root, profile, unit.id);
      const history = attempts(dir).map(n => readAttempt(join(dir, String(n)), unit, profile, plan.build, true));
      const first = history[0] ?? { status: "unrun", reason: "not-attempted", detected: null, supported: null,
        flagged: null, observedEffort: null, responseModel: null, elapsedMs: null, tokens: null };
      return { caseId: unit.id, expected: unit.expected, ...first, attempts: history.length, attemptHistory: history };
    });
    const completed = trials.filter(t => t.status === "completed");
    const judgments = trials.flatMap(t => t.automated ? [t.automated] : []);
    const controls = completed.filter(t => t.flagged !== null);
    const elapsed = completed.map(t => t.elapsedMs).filter(Number.isFinite), metered = completed.map(t => t.tokens).filter(Number.isFinite);
    return { ...profile, trials, summary: { completed: completed.length, total: trials.length,
      workerCompleted: trials.filter(t => t.workerCompleted).length, pending: trials.filter(t => t.status === "pending").length,
      plannedBugs: plan.cases.reduce((n,c) => n + c.expected, 0), plannedControls: plan.cases.filter(c => c.kind === "control").length,
      automatedHits: judgments.reduce((n,s) => n + s.hits.length, 0),
      automatedGrounded: judgments.reduce((n,s) => n + s.grounded.length, 0),
      confirmedMisses: judgments.reduce((n,s) => n + s.missed.length, 0),
      pendingIssues: judgments.reduce((n,s) => n + new Set(s.pending.map(p => p.issueId)).size, 0),
      bugsDetected: completed.reduce((n,t) => n + t.detected, 0), bugsSupported: completed.reduce((n,t) => n + t.supported, 0),
      bugsEvaluated: completed.reduce((n,t) => n + t.expected, 0), controlsFlagged: controls.filter(t => t.flagged).length,
      controlsEvaluated: controls.length, medianElapsedMs: median(elapsed), timed: elapsed.length,
      medianTokens: median(metered), metered: metered.length } };
  }) };
}
