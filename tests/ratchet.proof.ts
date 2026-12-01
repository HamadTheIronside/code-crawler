import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prepareFixture } from "../evals/fixture.ts";
import { git } from "../packages/git/snapshot.ts";
import { startWorker } from "../apps/worker/service.ts";
import { ratchetCheck } from "../packages/checks/ratchet/index.ts";

test("Ratchet distinguishes an unchecked claim from a stale script after only the manifest changes", async () => {
  const trial = prepareFixture("evals/cases/fee-policy/snapshot");
  const worker = await startWorker(join(trial.root, "worker.sqlite"), 0, [await ratchetCheck()], false);
  const put = (p: string, value: string) => writeFileSync(join(trial.directory, p), value);
  const commit = (title: string) => {
    git(trial.directory, ["add", "."]);
    git(trial.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", title]);
  };
  const poll = async () => {
    await fetch(worker.url + "/v1/repositories", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ directory: trial.directory }) });
    const [watch] = await (await fetch(worker.url + "/v1/watches")).json();
    const job = watch.current.find((j: { checkId: string }) => j.checkId === "ratchet");
    assert.ok(job, "Ratchet must run");
    const run = await (await fetch(`${worker.url}/v1/check-runs/${job.lastRun}`)).json();
    const findings = await (await fetch(`${worker.url}/v1/findings?run=${job.lastRun}`)).json();
    return { run, findings };
  };
  try {
    mkdirSync(join(trial.directory, "apps/store"), { recursive: true });
    put("AGENTS.md", "# Checks\nRun `npm run verify` before sending changes.\nAlways use `pnpm`, never `npm` or `yarn`.\n");
    put("apps/store/AGENTS.md", "# Checks\nRun `npm run verify` before sending changes.\n");
    put("apps/store/package.json", JSON.stringify({ name: "store", scripts: {} }));
    put("package.json", JSON.stringify({ name: "suite", workspaces: ["apps/*"], scripts: { test: "node --test", verify: "npm test" } }));
    commit("Document root script");
    const a = await poll();
    assert.equal(a.run.status, "completed", JSON.stringify(a.run));
    assert.ok(a.run.diagnostics.some((s: string) => s.includes("W102")));
    assert.ok(!a.findings.some((f: { claim: { subject: { path: string } } }) => f.claim.subject.path === "AGENTS.md"));
    put("package.json", JSON.stringify({ name: "suite", workspaces: ["apps/*"], scripts: { test: "node --test" } }));
    commit("Remove verify script");
    const b = await poll();
    const root = b.findings.find((f: { claim: { subject: { path: string } } }) => f.claim.subject.path === "AGENTS.md");
    assert.ok(root, JSON.stringify(b));
    assert.equal(root.claim.code, "W103");
    assert.equal(root.evidence[0].revision, b.run.revision);
    assert.match(root.evidence[0].excerpt, /npm run verify/);
    assert.notEqual(a.run.revision, b.run.revision);
  } finally { await worker.close(); trial.close(); }
});
