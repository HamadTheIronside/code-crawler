import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { prepareFixture } from "../evals/fixture.ts";
import { loadSnapshotCase, runSnapshotContract } from "../evals/snapshot-case.ts";
import { git, snapshot } from "../packages/git/snapshot.ts";

const manifest = JSON.parse(readFileSync("evals/snapshot-manifest.json", "utf8")) as {
  pairs: { family: string; bug: string; control: string }[];
};
const blobId = (text: string) => createHash("sha1").update(`blob ${Buffer.byteLength(text)}\0`).update(text).digest("hex");

test("the manifest enumerates the entire corpus exactly once", () => {
  const ids = manifest.pairs.flatMap(p => [p.bug, p.control]);
  assert.equal(new Set(manifest.pairs.map(p => p.family)).size, 17);
  assert.deepEqual(ids.sort(), readdirSync("evals/cases").sort());
});

for (const { bug, control } of manifest.pairs) {
  test(`pair: ${bug}`, () => {
    const subjects = [bug, control].map(id => {
      const directory = join("evals/cases", id);
      return { directory, label: loadSnapshotCase(directory), trial: prepareFixture(join(directory, "snapshot")) };
    });
    try {
      const [bad, good] = subjects;
      assert.equal(bad.label.issues.length, 1);
      assert.equal(good.label.issues.length, 0);
      assert.equal(bad.label.oracle?.file, good.label.oracle?.file);
      assert.deepEqual(bad.label.requiredReads, good.label.requiredReads);
      for (const { trial, label, directory } of subjects) {
        const reader = snapshot(trial.directory, trial.revision);
        assert.deepEqual(git(trial.directory, ["rev-list", "--all"]).trim().split("\n"), [trial.revision]);
        assert.throws(() => git(trial.directory, ["cat-file", "-e", trial === bad.trial ? good.trial.revision : bad.trial.revision]));
        assert.throws(() => reader.read("../case.json"));
        if (label.oracle) {
          // A complete allowlist, not a filename blacklist: no oracle/test, paired
          // code, metadata, history, config, or future fix can be reached by Pi.
          assert.deepEqual([...reader.files()].sort(), [...label.requiredReads!].sort());
          assert.ok(!reader.files().some(p => /(?:^|\/)(?:evals?|tests?|oracles?)\/|\.test\./.test(p)));
        }
        for (const issue of label.issues) {
          for (const anchor of issue.anchors) {
            assert.ok(reader.read(anchor.path).includes(anchor.text), `${bug}: missing ${anchor.role}`);
          }
        }
        if (bug === "historical") {
          const blob = trial === bad.trial ? "a3a99e36d21e9a57536297058de3fdd114ca28b3" : "68c99c530752deda2ee5dbca93e149208b490328";
          assert.equal(blobId(reader.read("packages/git/remote.ts")), blob);
        }
        // Historical local-only controls require Linux user/network namespaces.
        // Their real contracts still run through the eval CLI on supported hosts.
        if (!label.oracle) continue;
        const contract = runSnapshotContract(directory, trial, label);
        assert.equal(contract.status, 0, contract.output);
        const other = trial === bad.trial ? good : bad;
        assert.notDeepEqual(JSON.parse(contract.output), other.label.oracle!.expected);
      }
    } finally { for (const { trial } of subjects) trial.close(); }
  });
}
