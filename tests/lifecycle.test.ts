import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { prepareFixture } from "../evals/fixture.ts";
import { startWorker } from "../apps/worker/service.ts";
import { documentedCharge } from "../packages/checks/documented-charge.ts";
import { git } from "../packages/git/snapshot.ts";

test("manual tags and distinct workspace identities survive moved lines; correction and missing evidence differ", async () => {
  const trial = prepareFixture("evals/cases/fee-policy/snapshot");
  const worker = await startWorker(join(trial.root, "worker.sqlite"), 0, [documentedCharge], false);
  const api = async (path: string, value?: unknown) => {
    const r = await fetch(worker.url + "/v1/" + path, value === undefined ? {} :
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(value) });
    assert.ok(r.ok, `${path}: ${r.status}`); return r.json();
  };
  const commit = (title: string) => {
    git(trial.directory, ["add", "."]);
    git(trial.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", title]);
    return git(trial.directory, ["rev-parse", "HEAD"]).trim();
  };
  const poll = () => api("repositories", { directory: trial.directory });
  try {
    mkdirSync(join(trial.directory, "other"));
    for (const p of ["pricing.ts", "pricing.test.ts"]) writeFileSync(join(trial.directory, "other", p), readFileSync(join(trial.directory, p)));
    commit("Second workspace");
    const { id } = await poll();
    const issues = () => api(`issues?repo=${id}`);
    const [a, b] = await issues();
    assert.notEqual(a.id, b.id);
    await api("tags", { repo: id, issue: a.id, action: "remove", tag: "stale comment" });
    await api("tags", { repo: id, issue: b.id, action: "rename", tag: "stale comment", replacement: "documentation" });
    const file = (issue: typeof a) => join(trial.directory, issue.finding.claim.subject.path);
    for (const issue of [a, b]) writeFileSync(file(issue), "\n" + readFileSync(file(issue), "utf8"));
    commit("Move lines"); await poll();
    const moved = await issues();
    assert.deepEqual(moved.map((i: typeof a) => i.id), [a.id, b.id]);
    assert.deepEqual(moved.map((i: typeof a) => i.finding.tags), [[], ["documentation"]]);
    assert.equal(moved[0].finding.evidence[0].start, a.finding.evidence[0].start + 1);
    writeFileSync(file(a), readFileSync("evals/cases/fee-clean/snapshot/pricing.ts"));
    unlinkSync(file(b));
    const corrected = commit("Correct one; remove the other");
    await poll();
    const after = await issues();
    assert.equal(after[0].status, "corrected"); assert.equal(after[0].correctedAt, corrected);
    assert.ok(after[0].resolutionEvidence.every((e: { revision: string }) => e.revision === corrected));
    assert.equal(after[1].status, "needs recheck"); assert.equal(after[1].correctedAt, null);
    const old = await api(`source?repo=${id}&revision=${a.lastSeen}&path=${encodeURIComponent(a.finding.claim.subject.path)}`);
    assert.match(old.text, /2%/);
    git(trial.directory, ["switch", "-c", "prior-head", a.lastSeen]);
    await poll();
    assert.deepEqual((await issues()).map((i: typeof a) => [i.id, i.status]), [[a.id, "open"], [b.id, "open"]]);
  } finally { await worker.close(); trial.close(); }
});

test("a late inspection reads A after B has completed without replacing B's findings or map", async () => {
  const trial = prepareFixture("evals/cases/fee-policy/snapshot");
  const started = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>();
  let visits = 0;
  const worker = await startWorker(join(trial.root, "worker.sqlite"), 0, [{ ...documentedCharge, async inspect(s) {
    const visit = ++visits;
    if (visit === 2) { started.resolve(); await finish.promise; }
    const result = await documentedCharge.inspect(s);
    if (visit === 1) result.status = "incomplete";
    return result;
  } }], false);
  const post = (path: string, value: unknown) => fetch(worker.url + "/v1/" + path, { method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify(value) }).then(r => r.json());
  try {
    const { id } = await post("repositories", { directory: trial.directory });
    const late = post("check-runs", { repo: id, check: documentedCharge.id });
    await started.promise;
    writeFileSync(join(trial.directory, "pricing.ts"), readFileSync("evals/cases/fee-clean/snapshot/pricing.ts"));
    git(trial.directory, ["add", "pricing.ts"]);
    git(trial.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "New head"]);
    const head = git(trial.directory, ["rev-parse", "HEAD"]).trim();
    await post("repositories", { directory: trial.directory });
    finish.resolve();
    const run = await late;
    const [old] = await (await fetch(worker.url + "/v1/findings?run=" + run.id)).json();
    assert.equal(old.evidence[0].revision, trial.revision);
    const [current] = await (await fetch(worker.url + "/v1/issues?repo=" + id)).json();
    assert.equal(current.correctedAt, head);
    const map = await (await fetch(worker.url + "/v1/memory?repo=" + id)).json();
    assert.equal(map.revision, head);
    assert.equal(map.nodes[0].evidence.revision, head);
  } finally { finish.resolve(); await worker.close(); trial.close(); }
});
