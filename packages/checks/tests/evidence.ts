import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { git } from "../../git/snapshot.ts";
import type { ReturnTest } from "../../plugin-api/index.ts";
import type { TestEvidence } from "../../protocol/client.ts";
import { redact } from "../../core/redact.ts";

const execute = promisify(execFile);
export function returnTestSource(test: ReturnTest) {
  return `import assert from "node:assert/strict";
import test from "node:test";
import * as subject from ${JSON.stringify("./" + test.path)};

test("the exported return type agrees with its declaration", () => {
  const actual = typeof Reflect.get(subject, ${JSON.stringify(test.symbol)})();
  console.log("crawler-return-type=" + actual);
  assert.equal(actual, ${JSON.stringify(test.expectedType)}, "declared return type mismatch");
});
`;
}

export async function collectEvidence(directory: string, base: string, test: ReturnTest, localOnly = false): Promise<TestEvidence> {
  const source = returnTestSource(test);
  const digest = createHash("sha256").update(base).update("\0").update(test.key).update("\0").update(source).digest("hex");
  const branch = "crawler/evidence/" + digest;
  const ref = `refs/heads/${branch}`;
  const temporary = mkdtempSync(join(tmpdir(), "crawler-evidence-"));
  const checkout = join(temporary, "tree"), hooks = join(temporary, "no-hooks");
  const bare = (args: string[]) => git(directory, ["-c", `core.hooksPath=${hooks}`, ...args]);
  const work = (args: string[]) => git(checkout, ["-c", `core.hooksPath=${hooks}`, ...args], {
    GIT_AUTHOR_NAME: "Code Crawler", GIT_COMMITTER_NAME: "Code Crawler",
    GIT_AUTHOR_EMAIL: "crawler@localhost", GIT_COMMITTER_EMAIL: "crawler@localhost",
  });
  let name = `.code-crawler-${digest}.test.ts`;
  while (bare(["ls-tree", base, "--", name])) name = "_" + name;
  const command = ["node", "--test", "--test-reporter=tap", "--", name];
  const record: TestEvidence = { base, branch, tip: null, command, expected: test.expectedType, actual: null,
    status: "unverified", output: "", diff: "" };
  let added = false;
  try {
    let tip: string | undefined;
    try { tip = bare(["rev-parse", "--verify", `${ref}^{commit}`]).trim(); } catch { /* First attempt. */ }
    bare(["worktree", "add", "--detach", checkout, tip ?? base]); added = true;
    if (!tip) {
      writeFileSync(join(checkout, name), source, { flag: "wx" });
      work(["add", "--force", "--", name]);
      const tree = work(["write-tree"]).trim();
      const proposed = work(["commit-tree", tree, "-p", base, "-m", "Record exported return contract"]).trim();
      try { bare(["update-ref", ref, proposed, "0".repeat(base.length)]); } catch { /* Verify the winner below. */ }
      tip = bare(["rev-parse", "--verify", `${ref}^{commit}`]).trim();
    }
    if (bare(["rev-parse", `${tip}^`]).trim() !== base || bare(["diff", "--name-only", "-z", base, tip]) !== name + "\0" ||
        bare(["show", `${tip}:${name}`]) !== source) throw new Error("Existing evidence reference does not match the proposal");
    record.tip = tip;
    record.diff = redact(bare(["diff", "--no-ext-diff", "--no-textconv", base, tip, "--", name]));
    let exit = 0;
    try {
      const [program, ...args] = localOnly ? ["unshare", "-Urn", "--", process.execPath, ...command.slice(1)] :
        [process.execPath, ...command.slice(1)];
      // This is a new top-level test runner even when the worker is hosted by node:test.
      const { NODE_TEST_CONTEXT: _runnerContext, ...env } = process.env;
      const result = await execute(program, args, { cwd: checkout, maxBuffer: Infinity, env });
      record.output = redact(result.stdout + result.stderr);
    } catch (e) {
      const failure = e as { code?: number; stdout?: string; stderr?: string };
      exit = failure.code ?? -1;
      record.output = redact((failure.stdout ?? "") + (failure.stderr ?? ""));
    }
    record.actual = /^# crawler-return-type=(\w+)\r?$/m.exec(record.output)?.[1] ?? null;
    if (exit === 0 && record.actual === record.expected) record.status = "passed";
    if (exit === 1 && record.actual && record.actual !== record.expected &&
        record.output.includes("declared return type mismatch") && record.output.includes("ERR_ASSERTION") &&
        /^# fail 1\r?$/m.test(record.output)) record.status = "confirmed";
  } catch { record.output = "Could not prepare or verify the local evidence branch"; }
  finally {
    try { if (added) bare(["worktree", "remove", "--force", checkout]); }
    finally { rmSync(temporary, { recursive: true, force: true }); }
  }
  return record;
}
