import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { once } from "node:events";
import { request } from "node:http";
import { setImmediate } from "node:timers/promises";
import { startWorker } from "../apps/worker/service.ts";
import { prepareFixture } from "../evals/fixture.ts";
import { documentedCharge } from "../packages/checks/documented-charge.ts";
import type { Check } from "../packages/plugin-api/index.ts";

test("shutdown during registration saves the current inspection and leaves queued work for restart", async () => {
  const trial = prepareFixture("evals/cases/fee-policy/snapshot");
  const database = join(trial.root, "worker.sqlite");
  const started = Promise.withResolvers<void>();
  const first: Check = { ...documentedCharge, async inspect(s) {
    started.resolve();
    await setImmediate(); // Finish this inspection after shutdown has been requested.
    return documentedCharge.inspect(s);
  } };
  const checks = [first, { ...documentedCharge, id: "next-check" }];
  const register = async (url: string) => {
    const response = await fetch(url + "/v1/repositories", { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ directory: trial.directory }) });
    assert.equal(response.status, 200);
    return response.json();
  };
  let worker = await startWorker(database, 0, checks, false);
  let stopping: Promise<void> | undefined;
  try {
    const registration = register(worker.url);
    // The registration is still awaiting its poll. No timer or slow operation
    // is needed: the next queued check cannot start until this one returns.
    await Promise.race([started.promise, registration.then(() => assert.fail("Registration skipped the check"))]);
    stopping = worker.close();
    const { id } = await registration;
    await stopping;

    const db = new DatabaseSync(database, { readOnly: true });
    let completed;
    try {
      const jobs = db.prepare("SELECT checkId,status,attempts,lastRun FROM jobs WHERE repo=? ORDER BY rowid").all(id);
      assert.deepEqual(jobs.map(j => [j.checkId, j.status, j.attempts]), [
        [first.id, "completed", 1], ["next-check", "pending", 0],
      ]);
      completed = jobs[0].lastRun;
      assert.equal(db.prepare("SELECT count(*) AS n FROM findings WHERE run=?").get(completed)?.n, 1);
    } finally { db.close(); }

    await worker.close();
    worker = await startWorker(database, 0, checks, false);
    stopping = undefined;
    assert.equal((await register(worker.url)).id, id);
    const [watch] = await (await fetch(worker.url + "/v1/watches")).json();
    assert.equal(watch.current[0].lastRun, completed);
    assert.deepEqual(watch.current.map((j: { status: string; attempts: number }) => [j.status, j.attempts]),
      [["completed", 1], ["completed", 1]]);
  } finally { await (stopping ?? worker.close()); trial.close(); }
});

test("a request still reading its body at shutdown gets a reply without starting work", async () => {
  const trial = prepareFixture("evals/cases/fee-policy/snapshot");
  const database = join(trial.root, "worker.sqlite");
  const worker = await startWorker(database, 0, [], false);
  const req = request(worker.url + "/v1/watches", { method: "POST",
    headers: { expect: "100-continue", "content-type": "application/json", connection: "close" } });
  try {
    const continued = once(req, "continue");
    const reply = once(req, "response");
    req.flushHeaders();
    await continued;
    const stopped = worker.close();
    req.end(JSON.stringify({ source: trial.directory }));
    const [response] = await reply;
    response.resume();
    assert.equal(response.statusCode, 503);
    await stopped;
    const db = new DatabaseSync(database, { readOnly: true });
    try { assert.equal(db.prepare("SELECT count(*) AS n FROM watches").get()?.n, 0); }
    finally { db.close(); }
  } finally { req.destroy(); await worker.close(); trial.close(); }
});
