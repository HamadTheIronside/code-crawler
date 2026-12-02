import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import test from "node:test";
import { startWorker } from "../apps/worker/service.ts";
import { prepareFixture } from "../evals/fixture.ts";
import { readSourceDiff } from "../packages/git/source.ts";
import { git } from "../packages/git/snapshot.ts";
import type { SourceDiff } from "../packages/protocol/client.ts";

test("source clients compare only recorded Git objects, including renames, missing parents and redacted lines", async () => {
  const trial = prepareFixture("evals/cases/fee-policy/snapshot");
  const worker = await startWorker(join(trial.root, "worker.sqlite"), 0, [], false);
  const write = (name: string, value: string | Buffer) => writeFileSync(join(trial.directory, name), value);
  const commit = () => {
    git(trial.directory, ["add", "-A"]);
    git(trial.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Fixture change"]);
    return git(trial.directory, ["rev-parse", "HEAD"]).trim();
  };
  try {
    assert.equal((await readSourceDiff(trial.directory, trial.revision, "pricing.ts")).status, "no-parent");
    const privateText = (body: string) => `-----BEGIN EXAMPLE PRIVATE KEY-----\n${body}\n-----END EXAMPLE PRIVATE KEY-----\n`;
    write("changed.txt", privateText("PARENT_SENTINEL"));
    write("removed.txt", "a removed line\n");
    write(".env", "UNREPORTABLE\n");
    const parent = commit();
    const name = "renamed [1].ts";
    git(trial.directory, ["mv", "pricing.ts", name]);
    git(trial.directory, ["mv", ".env", "looks-public.txt"]);
    git(trial.directory, ["rm", "removed.txt"]);
    write("changed.txt", privateText("HEAD_SENTINEL"));
    write("binary.bin", Buffer.from([0, 1, 2]));
    write("big.txt", "a".repeat(1024 * 1024 + 1));
    write("addition.txt", "<script>literal text</script>");
    const revision = commit();
    write("addition.txt", "WORKTREE_SENTINEL");
    const registered = await fetch(worker.url + "/v1/repositories", { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ directory: trial.directory }) });
    const { id: repo } = await registered.json();
    const req = (route: string, path: string, extra = {}) => fetch(`${worker.url}/v1/${route}?` +
      new URLSearchParams({ repo, revision, path, ...extra }));
    const diff = async (path: string): Promise<SourceDiff> => {
      const r = await req("source-diff", path); assert.equal(r.status, 200); return r.json();
    };
    const cli = (command: string, path: string) => promisify(execFile)(process.execPath, ["apps/cli/main.mjs", command,
      "--repo", repo, "--revision", revision, "--path", path], { env: { ...process.env, CRAWLER_PORT: new URL(worker.url).port } });
    const expected = { path: "addition.txt", revision, text: "<script>literal text</script>" };
    assert.deepEqual(await (await req("source", "addition.txt")).json(), expected);
    assert.deepEqual(JSON.parse((await cli("get-source", "addition.txt")).stdout), expected);
    const added = await diff("addition.txt");
    assert.equal(added.status, "added"); assert.equal(added.baseRevision, parent); assert.equal(added.after?.text, expected.text);
    assert.deepEqual(added.hunks, [{ oldStart: 0, newStart: 1, operations: "+" }]);
    assert.deepEqual(JSON.parse((await cli("get-source-diff", "addition.txt")).stdout), added);
    const modified = await diff("changed.txt");
    assert.equal(modified.status, "modified"); assert.equal(modified.before?.text, modified.after?.text);
    assert.doesNotMatch(JSON.stringify(modified), /SENTINEL/);
    assert.deepEqual(modified.hunks, [{ oldStart: 1, newStart: 1, operations: " -+ " }]);
    const renamed = await diff(name);
    assert.equal(renamed.status, "renamed"); assert.equal(renamed.before?.path, "pricing.ts");
    assert.equal((await diff("pricing.ts")).after?.path, name);
    assert.equal((await diff("pricing.test.ts")).status, "unchanged");
    const deleted = await diff("removed.txt");
    assert.equal(deleted.hunks[0].operations, "-"); assert.equal(deleted.status, "deleted");
    for (const hidden of [".env", "looks-public.txt", "missing.txt"]) assert.equal((await req("source-diff", hidden)).status, 404);
    assert.equal((await req("source-diff", "changed.txt", { revision: parent })).status, 404, "parent is not independently observed");
    assert.equal((await req("source", "big.txt", { maxBytes: "1000" })).status, 413);
    assert.equal((await req("source", "big.txt", { maxBytes: "-1" })).status, 400);
    assert.equal((await req("source", "binary.bin", { maxBytes: "1000" })).status, 415);
    assert.match((await diff("big.txt")).detail!, /preview budget/);
    assert.match((await diff("binary.bin")).detail!, /Binary/);
    const shallow = join(trial.root, "shallow");
    git(trial.root, ["clone", "--bare", "--depth=1", pathToFileURL(trial.directory).href, shallow]);
    const unavailable = await readSourceDiff(shallow, revision, "changed.txt");
    assert.equal(unavailable.status, "base-unavailable");
    assert.equal(unavailable.baseRevision, parent); assert.equal(unavailable.hunks.length, 0);
  } finally { await worker.close(); trial.close(); }
});
