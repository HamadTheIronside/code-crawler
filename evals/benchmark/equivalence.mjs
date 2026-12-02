import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { digest, project, readJSON } from "./freeze.mjs";
import { atomicJSON } from "./probe.mjs";

const { values } = parseArgs({ options: {
  original: { type: "string" }, replacement: { type: "string" }, out: { type: "string" },
} });
assert(values.original && values.replacement && values.out);
const original = resolve(values.original), replacement = resolve(values.replacement);
assert.notEqual(original, replacement);
const read = (root, path) => readJSON(join(root, path));
const hash = (root, path) => digest(readFileSync(join(root, path)));
const baseline = read(original, "plan.json"), next = read(replacement, "plan.json");
const before = read(original, "history-plan.json"), after = read(replacement, "history-plan.json");
const invariants = ({ revision, capabilitiesDigest, ...rest }) => rest;
assert.deepEqual(invariants(next.build), invariants(baseline.build));
assert.deepEqual(next.cases, baseline.cases);
assert.deepEqual(invariants(after.build), invariants(before.build));
assert.equal(before.fingerprint, after.fingerprint);
assert.equal(before.corpusVersion, after.corpusVersion);
assert.equal(before.scorerVersion, after.scorerVersion);
assert.deepEqual(before.scenarios, after.scenarios);
assert.deepEqual(next.profiles, after.profiles);
assert(next.profiles.length > 0 && next.profiles.every(p => p.model === "gpt-6.2-sol" && p.status === "supported"));
const product = ["apps/worker", "packages", "package-lock.json", "evals/build.ts"];
function unchanged(a, b, paths) {
  execFileSync("git", ["diff", "--exit-code", a, b, "--", ...paths], { cwd: project, stdio: "pipe" });
}
unchanged(baseline.build.revision, next.build.revision, [...product, "evals/cases", "evals/oracles", "evals/fixture.ts",
  "evals/run.ts", "evals/score.ts", "evals/snapshot-case.ts", "evals/snapshot-manifest.json", "evals/benchmark/summary.mjs"]);
unchanged(before.revision, after.revision, [...product, "evals/lifecycle", "evals/benchmark/history-summary.mjs"]);
const receipt = {
  schemaVersion: 1, kind: "replacement-cohort", verified: true,
  activeModels: ["gpt-6.2-astra", "gpt-6.1-terra", "gpt-6.2-sol"], supersededModels: ["gpt-6.1-sol"],
  snapshot: { originalRevision: baseline.build.revision, replacementRevision: next.build.revision,
    originalPlanDigest: hash(original,"plan.json"), replacementPlanDigest: hash(replacement,"plan.json"),
    cases: next.cases.length, caseManifestDigest: digest(JSON.stringify(next.cases)), crawler: next.build.crawler,
    promptVersion: next.build.promptVersion, scorerDigest: next.build.scorerDigest, corpusVersion: next.build.corpusVersion, tools: next.build.tools },
  history: { originalRevision: before.revision, replacementRevision: after.revision,
    originalPlanDigest: hash(original,"history-plan.json"), replacementPlanDigest: hash(replacement,"history-plan.json"),
    fingerprint: after.fingerprint, corpusVersion: after.corpusVersion, scorerVersion: after.scorerVersion,
    scenarios: after.scenarios.map(s => s.id) },
  replacementProfiles: next.profiles.map(p => p.id),
};
atomicJSON(resolve(values.out), receipt);
console.log(`Matched ${receipt.snapshot.cases} snapshot units and ${after.scenarios.length} scenarios across ${next.profiles.length} replacement profiles.`);
