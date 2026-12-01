import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { prepareFixture } from "../evals/fixture.ts";
import { git, snapshot } from "../packages/git/snapshot.ts";

test("the production reader is pinned and cannot traverse into the scorer, sibling, or Git database", () => {
  const bad = prepareFixture("evals/cases/fee-policy/snapshot");
  const clean = prepareFixture("evals/cases/fee-clean/snapshot");
  try {
    const reader = snapshot(bad.directory, bad.revision);
    assert.deepEqual(Object.keys(reader).sort(), ["files", "read", "revision"]);
    assert.deepEqual(reader.files(), ["pricing.test.ts", "pricing.ts"]);
    for (const path of ["../case.json", "case.json", "..\\case.json", ".git/config", "/etc/passwd",
      join(clean.directory, "pricing.ts"), "../fee-clean/snapshot/pricing.ts", `${clean.revision}:pricing.ts`, "HEAD:pricing.ts"])
      assert.throws(() => reader.read(path));
    assert.deepEqual(git(bad.directory, ["rev-list", "--all"]).trim().split("\n"), [bad.revision]);
    assert.throws(() => git(bad.directory, ["cat-file", "-e", clean.revision]));
    writeFileSync(join(bad.directory, "pricing.ts"), "uncommitted");
    assert.match(reader.read("pricing.ts"), /2%/);
  } finally { bad.close(); clean.close(); }
});
