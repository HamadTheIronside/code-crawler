import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prepareFixture } from "../evals/fixture.ts";
import { git } from "../packages/git/snapshot.ts";
import { piCheck } from "../packages/agent/inspect.ts";
import { ratchetCheck } from "../packages/checks/ratchet/index.ts";
import { documentedCharge } from "../packages/checks/documented-charge.ts";
import { startWorker } from "../apps/worker/service.ts";
import { symlinkSync } from "node:fs";

test("missing Git, Pi settings and optional Ratchet produce diagnostics and recover independently", async () => {
  const trial = prepareFixture("evals/cases/fee-policy/snapshot");
  writeFileSync(join(trial.directory, "AGENTS.md"), "Use `npm test`.\n");
  git(trial.directory, ["add", "AGENTS.md"]);
  git(trial.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Guidance"]);
  const bin = join(trial.root, "bin"); mkdirSync(bin);
  const path = process.env.PATH!;
  const { execFileSync } = await import("node:child_process");
  const executable = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  const model = await piCheck(trial.root, join(trial.root, "empty-pi"));
  process.env.PATH = bin;
  const service = await startWorker(join(trial.root, "worker.sqlite"), 0, [documentedCharge, model, await ratchetCheck()], false);
  try {
    const api = async (p: string, value?: unknown) => (await fetch(service.url + "/v1/" + p, value === undefined ? {} :
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(value) })).json();
    await api("watches", { source: trial.directory });
    const { setTimeout: delay } = await import("node:timers/promises");
    const signal = AbortSignal.timeout(10000);
    for (;;) {
      const [watch] = await api("watches");
      if (watch.lastGit) { assert.match(watch.diagnostic, /Git executable unavailable/); break; }
      await delay(25, undefined, { signal });
    }
    symlinkSync(executable, join(bin, "git"));
    await api("repositories", { directory: trial.directory });
    const [watch] = await api("watches");
    assert.equal(watch.diagnostic, null);
    for (const [id, expected] of [["pi-review", /no configured/], ["ratchet", /executable unavailable/]] as const) {
      const run = await api("check-runs/" + watch.current.find((c: { checkId: string }) => c.checkId === id).lastRun);
      assert.equal(run.status, "incomplete");
      assert.match(run.diagnostics.join(" "), expected);
    }
    assert.equal((await api(`issues?repo=${watch.repo}`)).length, 1);
  } finally { process.env.PATH = path; await service.close(); trial.close(); }
});
