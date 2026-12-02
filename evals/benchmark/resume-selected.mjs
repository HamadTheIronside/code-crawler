// Resume the still-authorized part of an already sealed plan. Use the original
// coordinator and data root: its completed-cell checks and first-attempt
// receipts stay authoritative. Never run its unfiltered queue after cutover.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

process.umask(0o077);
const { values } = parseArgs({ options: {
  checkout: { type: "string" }, state: { type: "string" }, scope: { type: "string", default: "snapshot" },
  jobs: { type: "string", default: "3" },
} });
assert(values.checkout && values.state && ["snapshot", "history"].includes(values.scope));
const root = resolve(values.state), checkout = resolve(values.checkout);
const plan = JSON.parse(readFileSync(join(root, values.scope === "history" ? "history-plan.json" : "plan.json")));
const allowed = new Set(["gpt-6.2-astra", "gpt-6.1-terra"]);
const selected = plan.profiles.filter(p => allowed.has(p.model) && p.provider === "openai-codex" && p.status === "supported");
assert.equal(selected.length, 11);
const failed = [];
for (const p of selected) {
  assert.equal(p.id, `${p.model}-${p.effort}`);
  const command = [join(checkout, "evals/benchmark/matrix.mjs"), "run", "--scope", values.scope,
    "--profile", p.id, "--state", root, "--jobs", values.jobs];
  const log = (event, code = null) => appendFileSync(join(root, `allowlist-${values.scope}.jsonl`),
    JSON.stringify({ event, code, utc: new Date().toISOString(), profile: p.id, coordinator: plan.build.revision }) + "\n");
  log("dispatch");
  const result = spawnSync(process.execPath, command, { cwd: checkout, stdio: "inherit" });
  log("returned", result.status);
  if (result.status !== 0) failed.push(p.id);
}
assert.equal(failed.length, 0, `Check private attempts for ${failed.join(", ")}`);
