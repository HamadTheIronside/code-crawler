import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prepareFixture } from "../evals/fixture.ts";
import { git } from "../packages/git/snapshot.ts";
import { startWorker } from "../apps/worker/service.ts";
import { returnContract } from "../packages/checks/typescript.ts";
import { openStore } from "../packages/core/store.ts";

test("a callee-only commit breaks its unchanged caller; the same regression test passes independently, and its sole local branch recovers", async () => {
  const good = prepareFixture("evals/cases/return-clean/snapshot");
  const upstream = prepareFixture("evals/cases/return-clean/snapshot");
  const state = join(upstream.root, "worker.sqlite");
  let service = await startWorker(state, 0, [returnContract], false);
  const register = async () => (await (await fetch(service.url + "/v1/repositories", { method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify({ directory: upstream.directory }) })).json()).id;
  const current = async () => {
    const [watch] = await (await fetch(service.url + "/v1/watches")).json();
    return (await fetch(service.url + "/v1/findings?run=" + watch.current[0].lastRun)).json();
  };
  try {
    const repo = await register();
    assert.deepEqual(await current(), []);
    writeFileSync(join(upstream.directory, "billing.ts"), readFileSync("evals/cases/return-contract/snapshot/billing.ts"));
    git(upstream.directory, ["add", "billing.ts"]);
    git(upstream.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Change library shape"]);
    const refs = git(upstream.directory, ["show-ref"]);
    await register();
    const [finding] = await current();
    assert.equal(finding.claim.subject.path, "checkout.ts");
    const { base, tip, branch, status, command, actual, expected } = finding.testEvidence;
    assert.equal(status, "confirmed", finding.testEvidence.output);
    assert.equal(actual, "undefined"); assert.equal(expected, "number");
    const bare = join(upstream.root, "repos", repo);
    const name = command.at(-1);
    const bytes = git(bare, ["show", tip + ":" + name]);
    writeFileSync(join(good.directory, name), bytes);
    const { NODE_TEST_CONTEXT: _runnerContext, ...env } = process.env;
    const output = execFileSync(process.execPath, command.slice(1), { cwd: good.directory, encoding: "utf8", env });
    assert.match(output, /crawler-return-type=number/);
    assert.match(output, /# pass 1/);
    assert.deepEqual(git(bare, ["diff", "--name-only", base, tip]).trim().split("\n"), [name]);
    assert.equal(git(upstream.directory, ["status", "--porcelain"]), "");
    await service.close();
    // Reproduce the crash boundary: the evidence ref exists, but the result transaction never committed.
    const db = openStore(state);
    const run = db.prepare("SELECT lastRun FROM jobs WHERE repo=? AND revision=?").get(repo, base)!.lastRun;
    db.prepare("UPDATE jobs SET status='running',lastRun=NULL WHERE repo=? AND revision=?").run(repo, base);
    db.prepare("DELETE FROM findings WHERE run=?").run(run);
    db.close();
    service = await startWorker(state, 0, [returnContract], false);
    await register();
    const [restored] = await current();
    assert.equal(restored.testEvidence.tip, tip);
    assert.equal(restored.testEvidence.diff, git(bare, ["diff", base, tip]));
    assert.equal(git(bare, ["for-each-ref", "--format=%(refname:short)", "refs/heads/crawler/evidence"]).trim(), branch);
    assert.equal(git(upstream.directory, ["show-ref"]), refs);
    writeFileSync(join(upstream.directory, "package.json"), JSON.stringify({ dependencies: { unavailable: "file:missing-package.tgz" } }));
    git(upstream.directory, ["add", "package.json"]);
    git(upstream.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Uninstallable dependency"]);
    await register();
    const [unverified] = await current();
    assert.equal(unverified.testEvidence.status, "unverified");
    assert.equal(unverified.testEvidence.setup.status, "failed");
    assert.equal(unverified.testEvidence.actual, null);
  } finally { await service.close(); upstream.close(); good.close(); }
});
