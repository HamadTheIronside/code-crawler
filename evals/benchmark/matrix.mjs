import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, closeSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { crawlerBuild } from "../build.ts";
import { accountRuntime, atomicJSON, failureCode, verifyEndpoint } from "./probe.mjs";
import { caseDirectory, makePlan, project, readJSON, requirePinned, selectionPlan } from "./freeze.mjs";
import { attempts, cellDir, publicSnapshot, readAttempt } from "./summary.mjs";
import { publicHistory, readHistoryAttempt } from "./history-summary.mjs";

process.umask(0o077);
const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  state: { type: "string", default: ".local/benchmark" }, capabilities: { type: "string" }, out: { type: "string" },
  jobs: { type: "string", default: "4" }, profile: { type: "string" }, case: { type: "string" }, scenario: { type: "string" },
  scope: { type: "string", default: "snapshot" }, attempt: { type: "string" }, "retry-failed": { type: "boolean" },
} });
assert.equal(positionals.length, 1, "Use freeze, run, history-freeze, or export");
const action = positionals[0], root = resolve(values.state), planFile = join(root, "plan.json");
const jobs = Number(values.jobs);
assert(Number.isSafeInteger(jobs) && jobs >= 1);
assert(["snapshot", "history"].includes(values.scope));
mkdirSync(root, { recursive: true, mode: 0o700 });
const capabilities = resolve(values.capabilities ?? join(project, "evals/benchmark/capabilities.json"));
const getProfile = p => ({ provider: p.provider, model: p.model, effort: p.requestedEffort, name: p.id });
const historyDir = (p, id) => join(root, "history", p.id, id);

function providerFailure(state) {
  const dir = join(state, "investigations");
  if (!existsSync(dir)) return;
  for (const file of readdirSync(dir).filter(f => f.endsWith(".sqlite"))) {
    const db = new DatabaseSync(join(dir, file), { readOnly: true });
    try {
      for (const { record } of db.prepare("SELECT record FROM entries ORDER BY id DESC").iterate()) {
        const messages = JSON.parse(record).model ?? [];
        const error = messages.find(m => m.role === "assistant" && m.stopReason === "error");
        if (error) return failureCode(error.errorMessage);
      }
    } finally { db.close(); }
  }
}

async function one(plan) {
  const { observe } = await import("../run.ts");
  const profile = plan.profiles.find(p => p.id === values.profile);
  assert(profile);
  assert.notEqual(profile.model, "gpt-6.1-sol", "This model's receipts are archival only");
  const location = values.attempt;
  assert(location && !existsSync(join(location, "record.json")));
  const unit = plan.cases.find(c => c.id === values.case);
  assert(unit);
  assert.equal(crawlerBuild(), plan.build.crawler);
  let reason;
  // The committed public corpus includes the eight original local-only test fixtures.
  // Only this explicit matrix path opts into the chosen remote investigator for those inputs.
  const row = await observe(caseDirectory, unit.id, "matched-snapshot", plan.build.crawler,
    getProfile(profile), true, plan.build.corpusVersion, state => { reason = providerFailure(state); }, false);
  if (reason) atomicJSON(join(location, "failure.json"), { reason });
  atomicJSON(join(location, "record.json"), row);
}

function subprocess(script, args, dir) {
  return new Promise((ok, fail) => {
    const out = openSync(join(dir, "process.log"), "ax", 0o600);
    let child;
    try {
      child = spawn(process.execPath, [script, ...args], { cwd: project, stdio: ["ignore", out, out] });
      if (child.pid) writeFileSync(join(dir, "child.pid"), String(child.pid), { flag: "wx" });
    }
    finally { closeSync(out); }
    child.once("error", fail);
    child.once("exit", (code, signal) => ok({ code, signal }));
  });
}

function retryable(reason) { return ["rate-limit", "transport", "interrupted", "child-exit"].includes(reason); }
function lock(scope) {
  // An interrupted process leaves a PID. Never steal the lock from a live supervisor.
  const path = join(root, `${scope}.pid`);
  if (existsSync(path)) {
    const pid = Number(readFileSync(path, "utf8"));
    assert(Number.isSafeInteger(pid) && pid > 0);
    try { process.kill(pid, 0); throw Error(`Coordinator ${pid} still holds ${path}`); }
    catch (error) { if (error.code !== "ESRCH") throw error; }
    unlinkSync(path);
  }
  writeFileSync(path, String(process.pid), { flag: "wx" });
  return () => unlinkSync(path);
}

async function run(plan) {
  const admitted = values.profile ? plan.profiles.filter(p => p.id === values.profile) : plan.profiles;
  assert(admitted.length && admitted.every(p => p.model !== "gpt-6.1-sol"), "This plan includes a superseded Sol model; use the approved profile allowlist");
  const history = values.scope === "history";
  const hist = history && readJSON(join(root, "history-plan.json"));
  requirePinned(history ? hist.revision : plan.build.revision, values.scope);
  assert.equal(crawlerBuild(), plan.build.crawler);
  assert.equal(process.version, plan.build.tools.node);
  const runtime = await accountRuntime();
  for (const profile of admitted) verifyEndpoint(runtime.getModel(profile.provider, profile.model));
  await runtime.settleCredentialWrites();
  const profilesFile = join(root, `${values.scope}-profiles.json`);
  atomicJSON(profilesFile, { profiles: Object.fromEntries(plan.profiles.map(p => [p.id, {
    provider: p.provider, model: p.model, effort: p.requestedEffort }])) });
  const cases = history ? hist.scenarios : plan.cases;
  const first = plan.profiles.find(p => p.model === "gpt-6.2-sol" && p.requestedEffort === "high");
  const baseline = first ? cases.map(unit => ({ unit, profile: first })) : [];
  // Exercise an actual cross-file behavioral bug/control early; no case is dropped.
  if (!history) baseline.sort((a,b) => Number(b.unit.pair === "pagination") - Number(a.unit.pair === "pagination"));
  const rest = cases.flatMap(unit => plan.profiles.filter(p => p !== first).map(profile => ({ unit, profile })));
  const queue = [...baseline, ...rest].filter(({ unit, profile }) => (!values.profile || values.profile === profile.id) &&
    (!(values.case || values.scenario) || unit.id === (values.case || values.scenario)));
  assert(queue.length, "No matching units or profile");
  const release = lock(values.scope);
  const blocked = new Set();
  let stopReason = null, resumeAt = 0;
  async function next() {
    while (queue.length && !stopReason) {
      if (Date.now() < resumeAt) { await delay(resumeAt - Date.now()); continue; }
      const { unit, profile } = queue.shift();
      if (blocked.has(profile.id)) continue;
      const dir = history ? historyDir(profile, unit.id) : cellDir(root, profile, unit.id);
      const previous = attempts(dir);
      function record(dir) {
        if (!history) return readAttempt(dir, unit, profile, plan.build);
        return readHistoryAttempt(dir, unit, profile, plan.build, hist);
      }
      if (previous.length) {
        const lastDir = join(dir, String(previous.at(-1)));
        const last = record(lastDir);
        if (!(retryable(last.reason) || (values["retry-failed"] && ["authentication", "runner-failure", "provider-error"].includes(last.reason)))) continue;
        if (last.reason === "interrupted" && existsSync(join(lastDir, "child.pid"))) {
          try { process.kill(Number(readFileSync(join(lastDir, "child.pid"), "utf8")), 0); throw Error("Previous child still active; resume after it finishes"); }
          catch (error) { if (error.code !== "ESRCH") throw error; }
        }
      }
      const n = previous.length + 1, dest = join(dir, String(n));
      mkdirSync(dir, { recursive: true }); mkdirSync(dest);
      writeFileSync(join(dest, "start.json"), JSON.stringify({ started: new Date().toISOString(), profile: profile.id, unit: unit.id }));
      const script = history ? join(project, "evals/lifecycle/run.ts") : import.meta.filename;
      const args = history ? ["--scenario", unit.id, "--profiles", profilesFile, "--profile", profile.id,
        "--agent-dir", process.env.PI_CODING_AGENT_DIR, "--out", join(dest, "replay")] :
        ["one", "--state", root, "--profile", profile.id, "--case", unit.id, "--attempt", dest];
      const child = await subprocess(script, args, dest);
      if (child.code !== 0 && !existsSync(join(dest, "failure.json"))) {
        atomicJSON(join(dest, "failure.json"), { reason: child.signal ? "child-exit" : "runner-failure" });
      }
      const result = record(dest);
      console.log(JSON.stringify({ kind: values.scope, profile: profile.id, unit: unit.id, attempt: n,
        status: result.status, reason: result.reason, elapsedMs: result.elapsedMs ?? null }));
      if (retryable(result.reason)) {
        queue.push({ unit, profile });
        // Back off across the whole coordinator when the provider is unavailable.
        // The interval is bounded; total retries, cases and investigation time are not.
        resumeAt = Math.max(resumeAt, Date.now() + Math.min(900_000, 30_000 * 2 ** (n - 1)));
      } else if (["rejected-selection", "route-not-confirmed"].includes(result.reason)) {
        blocked.add(profile.id);
      } else if (["authentication", "runner-failure"].includes(result.reason)) {
        stopReason = result.reason;
      }
    }
  }
  try {
    const settled = await Promise.allSettled(Array.from({ length: jobs }, next));
    const failed = settled.find(s => s.status === "rejected");
    if (failed) throw failed.reason;
  }
  finally { release(); }
  if (stopReason) throw Error(`Coordinator stopped after ${stopReason}; recorded attempts retained`);
}

if (action === "freeze") {
  const plan = await makePlan(capabilities);
  if (existsSync(planFile)) assert.deepEqual(readJSON(planFile), plan);
  else writeFileSync(planFile, JSON.stringify(plan, null, 2) + "\n", { flag: "wx" });
  console.log(`Pinned ${plan.cases.length} snapshots × ${plan.profiles.length} profiles at ${plan.build.revision}`);
} else if (action === "history-freeze") {
  const { build, profiles } = await selectionPlan(capabilities, "history");
  const revision = build.revision;
  const { corpusVersion, scenarios } = readJSON(join(project, "evals/lifecycle/manifest.json"));
  const { historyFingerprint } = await import("../lifecycle/run.ts");
  const { scorerVersion } = await import("../lifecycle/score.ts");
  const pinned = { revision, corpusVersion, build, profiles, fingerprint: historyFingerprint(), scorerVersion, scenarios: scenarios.map(({ id }) => ({ id })) };
  const path = join(root, "history-plan.json");
  if (existsSync(path)) assert.deepEqual(readJSON(path), pinned);
  else writeFileSync(path, JSON.stringify(pinned, null, 2) + "\n", { flag: "wx" });
  console.log(`Pinned ${scenarios.length} scenarios at ${revision}`);
} else if (action === "one") {
  await one(readJSON(planFile));
  process.exit(0); // Pi's reusable connection pool needn't keep this isolated process alive.
} else if (action === "run") {
  await run(readJSON(values.scope === "history" ? join(root, "history-plan.json") : planFile));
} else if (action === "export") {
  assert(values.out, "Specify public output JSON with --out");
  const plan = readJSON(values.scope === "history" ? join(root, "history-plan.json") : planFile);
  if (values.scope === "snapshot") assert.deepEqual(plan, await makePlan(capabilities), "Export requires the pinned inputs and original profile plan");
  atomicJSON(resolve(values.out), values.scope === "history" ? publicHistory(plan, root, readJSON(join(root, "history-plan.json"))) : publicSnapshot(plan, root));
} else { throw Error(`Unknown command: ${action}`); }
