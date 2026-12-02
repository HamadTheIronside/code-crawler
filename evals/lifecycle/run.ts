import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { crawlerBuild } from "../build.ts";
import { loadProfile, type EvalProfile } from "../profiles.ts";
import { snapshot } from "../../packages/git/snapshot.ts";
import { createSubject, manifest, verifyBehavior } from "./fixture.ts";
import { publicResult } from "./project.ts";
import { observe, spawnWorker, type WorkerProcess } from "./protocol.ts";
import { scoreTrial } from "./score.ts";
import type { Revision, Stage, Trial } from "./types.ts";

export function historyFingerprint() {
  const hash = createHash("sha256");
  for (const name of ["manifest.json", "fixture.ts", "probe.ts", "score.ts", "protocol.ts", "child.ts", "run.ts", "project.ts", "types.ts"]) {
    hash.update(name + "\0").update(readFileSync(new URL(name, import.meta.url))).update("\0");
  }
  return `sha256:${hash.digest("hex")}`;
}

export async function replayScenario(options: { scenario: string; out: string; profile?: EvalProfile; agentDir?: string }) {
  const plan = manifest.scenarios.find(s => s.id === options.scenario);
  if (!plan) throw new Error(`Unknown scenario: ${options.scenario}`);
  const out = resolve(options.out), state = join(out, "state");
  mkdirSync(dirname(out), { recursive: true, mode: 0o700 });
  mkdirSync(out, { mode: 0o700 }); // Refuse to overwrite/blend trials.
  mkdirSync(state, { mode: 0o700 });
  const fingerprint = historyFingerprint();
  const save = (name: string, value: unknown) => writeFileSync(join(out, name), JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
  const subject = createSubject(out);
  const profile = options.profile;
  const trial: Trial = {
    scenario: plan.id, origin: profile ? "pi-worker" : "deterministic-worker",
    profile: profile ? { name: profile.name, provider: profile.provider, model: profile.model, effort: profile.effort } : null,
    corpusVersion: manifest.corpusVersion, build: crawlerBuild(), revisions: [], stages: [],
  };
  save("plan.json", { ...trial, fingerprint, plan });
  const add = (stage: Stage) => {
    appendFileSync(join(out, "stages.jsonl"), JSON.stringify(stage) + "\n", { mode: 0o600 });
    trial.stages.push(stage);
  };
  const start = () => spawnWorker({ state, profile, agentDir: options.agentDir, interrupt: plan.id === "recovery" && !trial.stages.length });
  let worker: WorkerProcess | undefined;
  try {
    worker = await start();
    // Drive explicit, completed polls through the API. No background timer between B and C in "skipped".
    await worker.api("settings", "PATCH", { gitPollSeconds: 86400 });
    for (const rev of plan.revisions) {
      const sha = subject.commit(rev);
      const s = snapshot(subject.directory, sha);
      const revision: Revision = { ...rev, sha, sources: Object.fromEntries(s.files().map(p => [p, s.read(p)])),
        contracts: verifyBehavior(subject.directory, sha, rev.broken) };
      trial.revisions.push(revision);
      appendFileSync(join(out, "revisions.jsonl"), JSON.stringify(revision) + "\n", { mode: 0o600 });
      for (const action of rev.actions) {
        if (action === "restart") {
          if (worker) await worker.stop();
          worker = undefined;
          worker = await start();
        }
        assert.ok(worker);
        if (action === "interrupt") {
          // Asynchronous registration lets us read the durable running job while the inspector is gated.
          await worker.api("watches", "POST", { source: subject.directory });
          await worker.interrupt();
          add(await observe(worker, state, revision, action));
          await worker.stop(true);
          worker = undefined;
        } else {
          if (action === "poll" || action === "restart")
            await worker.api("repositories", "POST", { directory: subject.directory });
          add(await observe(worker, state, revision, action));
        }
      }
    }
    await worker?.stop();
    worker = undefined;
    assert.equal(crawlerBuild(), trial.build, "Crawler changed during history replay");
    assert.equal(historyFingerprint(), fingerprint, "History runner/scorer/manifest changed during replay");
    const score = scoreTrial(trial);
    const result = { trial, score, fingerprint };
    save("result.json", result);
    const projection = publicResult(trial, score, fingerprint);
    save("public.json", projection);
    return projection;
  } catch (error) {
    save("error.json", { scenario: plan.id, finishedStages: trial.stages.length, status: "incomplete", message: String(error) });
    throw error;
  } finally {
    if (worker) await worker.stop(true);
  }
}

if (import.meta.main) {
  const { values } = parseArgs({ options: {
    scenario: { type: "string" }, out: { type: "string" }, profiles: { type: "string" }, profile: { type: "string" },
    "agent-dir": { type: "string" },
  } });
  if (!values.scenario || !values.out || !!values.profiles !== !!values.profile || (values["agent-dir"] && !values.profile))
    throw new Error("Usage: node evals/lifecycle/run.ts --scenario ID|all --out NEW_DIR [--profiles FILE --profile NAME --agent-dir DIR]");
  const profile = values.profiles && values.profile ? loadProfile(values.profiles, values.profile) : undefined;
  const scenarios = values.scenario === "all" ? manifest.scenarios.map(s => s.id) : [values.scenario];
  if (values.scenario === "all") {
    mkdirSync(dirname(resolve(values.out)), { recursive: true, mode: 0o700 });
    mkdirSync(values.out, { mode: 0o700 });
  }
  for (const scenario of scenarios) {
    const out = values.scenario === "all" ? join(values.out, scenario) : values.out;
    const row = await replayScenario({ scenario, out, profile, agentDir: values["agent-dir"] });
    console.log(JSON.stringify({ scenario, origin: row.origin, status: row.status, counts: row.counts, result: join(out, "result.json") }));
  }
}
