import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prepareFixture } from "../evals/fixture.ts";
import { git } from "../packages/git/snapshot.ts";
import { startWorker } from "../apps/worker/service.ts";
import { sourceChecks } from "../packages/checks/index.ts";

test("private helpers can change at the same SHA; incompatible checks are isolated", async () => {
  const trial = prepareFixture("evals/cases/fee-policy/snapshot");
  const dir = join(trial.root, "private");
  mkdirSync(dir);
  const plugin = (id: string, version: number) => `import {summary} from "./helper.mjs";
export default {apiVersion:${version},id:${JSON.stringify(id)},version:"1",triggers:["snapshot"],async inspect(s){
  const path="pricing.ts", line=s.read(path).split("\\n")[0];
  return {status:"completed",examined:[{path,detail:"Read source"}],diagnostics:[],findings:[{key:"observed",summary,tags:["private"],
  claim:{kind:"fixture-observation",subject:{path,symbol:"fee"}},evidence:[{role:"source",path,start:1,end:1,excerpt:line,revision:s.revision}]}]};}};`;
  writeFileSync(join(dir, "index.mjs"), plugin("private-note", 1));
  writeFileSync(join(dir, "helper.mjs"), 'export const summary="First version";');
  writeFileSync(join(trial.root, "checks.json"), JSON.stringify({ checks: { "private-note": dir } }));
  for (const [id, api] of [["repo-note", 1], ["incompatible", 2]] as const) {
    const root = join(trial.directory, "checks", id);
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "index.mjs"), plugin(id, api));
    writeFileSync(join(root, "helper.mjs"), 'export const summary="From committed module";');
  }
  writeFileSync(join(trial.directory, ".code-crawler.json"), JSON.stringify({ checks: {
    "repo-note": "./checks/repo-note", incompatible: "./checks/incompatible" } }));
  git(trial.directory, ["add", "."]);
  git(trial.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Register checks"]);
  const worker = await startWorker(join(trial.root, "worker.sqlite"), 0, sourceChecks, false);
  const poll = async () => {
    await fetch(worker.url + "/v1/repositories", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ directory: trial.directory }) });
    return (await (await fetch(worker.url + "/v1/watches")).json())[0];
  };
  const job = (w: Awaited<ReturnType<typeof poll>>, id: string) => {
    const row = w.current.find((j: { checkId: string }) => j.checkId === id);
    assert.ok(row, `Missing ${id}`); return row;
  };
  const findings = async (id: string) => (await fetch(worker.url + "/v1/findings?run=" + id)).json();
  try {
    const a = await poll();
    assert.equal((await findings(job(a, "private-note").lastRun))[0].summary, "First version");
    assert.equal((await findings(job(a, "repo-note").lastRun))[0].summary, "From committed module");
    assert.equal(job(a, "incompatible").status, "incomplete");
    assert.equal((await findings(job(a, "documented-charge").lastRun)).length, 1);
    writeFileSync(join(dir, "helper.mjs"), 'export const summary="Updated helper";');
    const b = await poll();
    assert.equal(b.head, a.head);
    assert.notEqual(job(b, "private-note").version, job(a, "private-note").version);
    assert.equal((await findings(job(b, "private-note").lastRun))[0].summary, "Updated helper");
    assert.equal(job(a, "repo-note").lastRun, job(b, "repo-note").lastRun);
  } finally { await worker.close(); trial.close(); }
});
