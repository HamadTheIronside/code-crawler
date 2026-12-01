import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { prepareFixture } from "../evals/fixture.ts";
import { git } from "../packages/git/snapshot.ts";
import { openStore } from "../packages/core/store.ts";
import { Monitor } from "../packages/core/monitor.ts";
import { documentedCharge } from "../packages/checks/documented-charge.ts";
import type { Check } from "../packages/plugin-api/index.ts";

test("Git polling follows advertised branch identity and endpoint tree across a rewrite, ignoring local-only changes", async () => {
  const trial = prepareFixture("evals/cases/fee-policy/snapshot");
  const db = openStore(join(trial.root, "state.sqlite"));
  const monitor = new Monitor(db, trial.root, [documentedCharge]);
  const repo = monitor.register(trial.directory);
  const bad = monitor.register(join(trial.root, "missing"));
  try {
    await Promise.all([monitor.poll(repo), monitor.poll(bad)]);
    let rows = monitor.list();
    assert.ok(rows.find(r => r.repo === bad)?.diagnostic);
    const watch = () => monitor.list().find(row => row.repo === repo)!;
    const a = watch();
    assert.equal(a.head, trial.revision);
    assert.equal(a.branch, "main");
    assert.equal(a.current[0]?.status, "completed");
    git(trial.directory, ["switch", "-c", "trunk"]);
    await monitor.poll(repo);
    assert.equal(watch().branch, "trunk");
    assert.equal(watch().current[0].lastRun, a.current[0].lastRun);
    writeFileSync(join(trial.directory, "scratch.ts"), "uncommitted");
    git(trial.directory, ["branch", "local-evidence"]);
    await monitor.poll(repo);
    assert.equal(watch().current[0].attempts, 1);
    git(trial.directory, ["switch", "--orphan", "new-root"]);
    writeFileSync(join(trial.directory, "now.ts"), "export const current = true;\n");
    git(trial.directory, ["add", "now.ts"]);
    git(trial.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "New tree"]);
    await monitor.poll(repo);
    assert.notEqual(watch().head, a.head);
    assert.equal(watch().current.length, 1);
    const record = JSON.parse(String(db.prepare("SELECT record FROM runs WHERE id=?").get(watch().current[0].lastRun)?.record));
    assert.equal(record.revision, watch().head);
    assert.deepEqual(record.examined.map((e: { path: string }) => e.path), ["now.ts"]);
    assert.equal(db.prepare("SELECT count(*) AS n FROM findings WHERE run=?").get(a.current[0].lastRun)?.n, 1);
    assert.equal(db.prepare("SELECT count(*) AS n FROM findings WHERE run=?").get(record.id)?.n, 0);
  } finally { await monitor.close(); db.close(); trial.close(); }
});

test("incomplete job retries at the same SHA, completed work survives restart and new check versions run", async () => {
  const trial = prepareFixture("evals/cases/fee-policy/snapshot");
  const db = openStore(join(trial.root, "state.sqlite"));
  let calls = 0;
  const check: Check = { ...documentedCharge, inspect(snapshot) {
    calls++;
    if (calls === 1) throw new Error("setup");
    return documentedCharge.inspect(snapshot);
  } };
  let monitor = new Monitor(db, trial.root, [check]);
  const repo = monitor.register(trial.directory);
  try {
    await monitor.poll(repo);
    assert.equal(monitor.list()[0].current[0].status, "incomplete");
    await monitor.close();
    monitor = new Monitor(db, trial.root, [check]);
    await monitor.poll(repo);
    assert.equal(monitor.list()[0].current[0].status, "completed");
    assert.equal(monitor.list()[0].current[0].attempts, 2);
    await monitor.poll(repo);
    assert.equal(calls, 2);
    await monitor.close();
    monitor = new Monitor(db, trial.root, [{ ...check, version: "2.0" }]);
    await monitor.poll(repo);
    assert.equal(calls, 3);
    assert.equal(monitor.list()[0].current[0].version, "2.0");
  } finally { await monitor.close(); db.close(); trial.close(); }
});
