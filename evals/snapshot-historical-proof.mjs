import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Independently materialize the complete runtime module from each upstream Git object.
// The probe never imports the fixture copies; this also works with a different checkout.
const project = fileURLToPath(new URL("../", import.meta.url));
const target = "packages/git/remote.ts";
const root = mkdtempSync(join(tmpdir(), "crawler-shallow-proof-"));
try {
  for (const [caseId, upstream, shallow] of [
    ["historical", "8ec12a9f4e9c2f70adbd0f319492b7e7e747b709", "fetched ref missing"],
    ["historical-clean", "0324caa40b4eb2d7d4eaa4bca37caa410d14c667", "retained"],
  ]) {
    const ref = `${upstream}:${target}`;
    const blob = execFileSync("git", ["rev-parse", ref], { cwd: project, encoding: "utf8" }).trim();
    const original = execFileSync("git", ["cat-file", "blob", ref], { cwd: project });
    assert.deepEqual(original, readFileSync(join(project, "evals/cases", caseId, "snapshot", target)));
    const directory = join(root, upstream);
    mkdirSync(join(directory, dirname(target)), { recursive: true });
    writeFileSync(join(directory, target), original);
    const output = execFileSync(process.execPath, [join(project, "evals/oracles/historical.mjs")], {
      cwd: directory, encoding: "utf8", env: { PATH: process.env.PATH, HOME: root, LC_ALL: "C", GIT_CONFIG_NOSYSTEM: "1" },
    });
    const observed = JSON.parse(output);
    assert.deepEqual(observed, { full: "retained", shallow });
    console.log(JSON.stringify({ caseId, upstream, target, blob, observed }));
  }
} finally { rmSync(root, { recursive: true, force: true }); }
