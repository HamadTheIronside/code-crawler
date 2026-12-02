import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prepareFixture } from "../evals/fixture.ts";
import { git } from "../packages/git/snapshot.ts";
import { startWorker } from "../apps/worker/service.ts";
import { sourceChecks } from "../packages/checks/index.ts";
import type { Issue, ListWatches200Item } from "../packages/protocol/client.ts";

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

test("a private check corrects only the label it cites at the new revision", async () => {
  const trial = prepareFixture("evals/cases/fee-clean/snapshot");
  const dir = join(trial.root, "labels");
  mkdirSync(dir);
  writeFileSync(join(trial.root, "checks.json"), JSON.stringify({ checks: { labels: dir } }));
  writeFileSync(join(dir, "index.mjs"), `
export default { apiVersion: 1, id: "labels", version: "1", triggers: ["snapshot"], inspect(s) {
  const findings = [], corrections = [];
  for (const path of ["policy.txt", "secondary.txt"]) {
    const label = s.read(path).trimEnd();
    const evidence = [{ role: "label", path, revision: s.revision, start: 1, end: 1, excerpt: label }];
    if (label === "retired label") {
      findings.push({ key: path, summary: "Retired label", tags: [], claim: { kind: "label",
        subject: { path, symbol: "label" } }, evidence });
    } else if (label === "current label") {
      corrections.push({ key: path, evidence });
    }
  }
  return { status: "completed", examined: [], diagnostics: [], findings, corrections };
} };`);
  const labels = (policy: string, secondary: string) => {
    writeFileSync(join(trial.directory, "policy.txt"), policy + "\n");
    writeFileSync(join(trial.directory, "secondary.txt"), secondary + "\n");
    git(trial.directory, ["add", "policy.txt", "secondary.txt"]);
    git(trial.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", policy]);
    return git(trial.directory, ["rev-parse", "HEAD"]).trim();
  };
  const worker = await startWorker(join(trial.root, "worker.sqlite"), 0, [], false);
  const poll = async () => {
    const response = await fetch(worker.url + "/v1/repositories", { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ directory: trial.directory }) });
    assert.ok(response.ok);
    return (await response.json()).id;
  };
  try {
    labels("retired label", "retired label");
    const id = await poll();
    const issues = async (): Promise<Issue[]> => (await fetch(worker.url + "/v1/issues?repo=" + id)).json();
    const before = await issues();
    assert.deepEqual(before.map(i => [i.finding.key, i.status]), [["policy.txt", "open"], ["secondary.txt", "open"]]);
    const revision = labels("current label", "unassessed");
    await poll();
    const after = await issues();
    assert.deepEqual(after.map(i => i.id), before.map(i => i.id));
    assert.deepEqual(after.map(i => [i.status, i.correctedAt]), [["corrected", revision], ["needs recheck", null]]);
    assert.deepEqual(after[0].resolutionEvidence, [{ role: "label", path: "policy.txt", revision, start: 1, end: 1, excerpt: "current label" }]);
    assert.deepEqual(after[1].resolutionEvidence, []);
  } finally { await worker.close(); trial.close(); }
});

test("private corrections must cite matching lines in the inspected snapshot", async () => {
  const trial = prepareFixture("evals/cases/fee-clean/snapshot");
  const overrides = {
    "wrong-revision": { revision: "0".repeat(40) }, "missing-file": { path: "absent.txt" },
    "invalid-range": { start: 0 }, "wrong-excerpt": { excerpt: "Not the committed line" },
  };
  const checks: Record<string, string> = {};
  for (const [id, fields] of Object.entries(overrides)) {
    const dir = checks[id] = join(trial.root, id);
    mkdirSync(dir);
    writeFileSync(join(dir, "index.mjs"), `
export default { apiVersion: 1, id: "${id}", version: "1", triggers: ["snapshot"], inspect(s) {
  const citation = { role: "source", path: "pricing.ts", revision: s.revision, start: 1, end: 1,
    excerpt: s.read("pricing.ts").split("\\n")[0], ...${JSON.stringify(fields)} };
  return { status: "completed", examined: [], diagnostics: [], findings: [],
    corrections: [{ key: "price", evidence: [citation] }] };
} };`);
  }
  writeFileSync(join(trial.root, "checks.json"), JSON.stringify({ checks }));
  const worker = await startWorker(join(trial.root, "worker.sqlite"), 0, [], false);
  try {
    const response = await fetch(worker.url + "/v1/repositories", { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ directory: trial.directory }) });
    assert.ok(response.ok);
    const [watch]: ListWatches200Item[] = await (await fetch(worker.url + "/v1/watches")).json();
    assert.equal(watch.current.length, Object.keys(checks).length);
    for (const job of watch.current) assert.equal(job.status, "incomplete", job.checkId);
  } finally { await worker.close(); trial.close(); }
});
