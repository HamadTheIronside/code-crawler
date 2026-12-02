import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { readJSON } from "./freeze.mjs";
import { attempts } from "./summary.mjs";

const dimensions = ["coverage","detection","attribution","duplicates","resolution","reinstatement","evidence","recovery","calls"];
const countNames = ["revisions","watchedRevisions","coveredRevisions","completedRuns","incompleteRuns","interruptedAttempts",
  "checkEntries","idleActions","idleCheckEntries","duplicateRecords","unexpectedFindings","missedReports","missedResolutions",
  "spuriousResolutions","idleModelCalls","observedAssistantTurns"];
const nonnegative = n => { assert(n === null || (Number.isFinite(n) && n >= 0)); return n; };

export function readHistoryAttempt(dir, unit, profile, build, pinned) {
  const file = join(dir, "replay/public.json");
  if (!existsSync(file)) {
    const failure = existsSync(join(dir, "failure.json")) ? readJSON(join(dir, "failure.json")).reason : null;
    assert([null,"child-exit","runner-failure","interrupted"].includes(failure));
    return { status: failure ? "failed" : "incomplete", reason: failure || "interrupted", result: null };
  }
  const row = readJSON(file);
  assert.equal(row.scenario, unit.id);
  assert.equal(row.origin, "pi-worker");
  assert.equal(row.fingerprint, pinned.fingerprint);
  assert.equal(row.corpusVersion, pinned.corpusVersion);
  assert.equal(row.build, build.crawler);
  assert.equal(row.profile.provider, profile.provider);
  assert.equal(row.profile.model, profile.model);
  assert.equal(row.profile.effort, profile.requestedEffort);
  const { observed } = row;
  const verified = row.versions.length && row.versions.every(v => v === `${build.promptVersion}:${profile.provider}/${profile.model}:${profile.requestedEffort}`) &&
    observed.routes.length === 1 && observed.routes[0] === `${profile.provider}/${profile.model}` &&
    observed.efforts.length === 1 && observed.efforts[0] === profile.effort &&
    observed.responseModels.every(m => m === null || m === profile.model) && !observed.unsupportedEfforts.length;
  // Keep failed route observations separate from measured history scores.
  if (!verified) return { status: "unverified", reason: "route-not-confirmed", result: null };
  assert(["passed","failed","incomplete"].includes(row.status));
  assert(row.revisions.every(sha => /^[0-9a-f]{40}$/.test(sha)));
  assert.equal(row.scorerVersion, pinned.scorerVersion);
  const metrics = Object.fromEntries(dimensions.map(dim => [dim, Object.fromEntries(
    ["passed","failed","incomplete"].map(k => [k, nonnegative(row.metrics[dim][k])]))]));
  const counts = Object.fromEntries(countNames.map(k => [k, nonnegative(row.counts[k])]));
  return { status: "observed", reason: null, result: { status: row.status, completed: row.completed === true,
    attempted: row.attempted === true, origin: "pi-worker", corpusVersion: pinned.corpusVersion, scorerVersion: pinned.scorerVersion,
    revisions: row.revisions, metrics, counts, observed: { efforts: [profile.effort], routes: [observed.routes[0]],
      responseModels: observed.responseModels, elapsedMs: nonnegative(observed.elapsedMs), tokens: nonnegative(observed.tokens) } } };
}

export function publicHistory(plan, root, pinned) {
  return { schemaVersion: 1, build: plan.build, history: pinned, profiles: plan.profiles.map(profile => ({
    ...profile, scenarios: pinned.scenarios.map(unit => {
      const dir = join(root, "history", profile.id, unit.id);
      const attemptHistory = attempts(dir).map(n => readHistoryAttempt(join(dir, String(n)), unit, profile, plan.build, pinned));
      return { id: unit.id, attempts: attemptHistory.length,
        first: attemptHistory[0] ?? { status: "unrun", reason: "not-attempted", result: null }, attemptHistory };
    }),
  })) };
}
