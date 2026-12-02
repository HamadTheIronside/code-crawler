import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { piCheck } from "../../packages/agent/inspect.ts";
import { prepareFixture } from "../fixture.ts";
import { crawlerBuild } from "../build.ts";
import { extensionModels, models, provider, selections } from "./probe.mjs";

export const project = fileURLToPath(new URL("../../", import.meta.url));
export const caseDirectory = join(project, "evals/cases");
export const digest = value => "sha256:" + createHash("sha256").update(value).digest("hex");
export const readJSON = file => JSON.parse(readFileSync(file, "utf8"));
const git = args => execFileSync("git", args, { cwd: project, encoding: "utf8" }).trim();
const commonInputs = ["apps/worker", "packages", "package-lock.json", "evals/profiles.ts",
  "evals/build.ts", "evals/benchmark/probe.mjs", "evals/benchmark/freeze.mjs", "evals/benchmark/matrix.mjs",
  "evals/benchmark/summary.mjs", "evals/benchmark/history-summary.mjs", "evals/benchmark/capabilities.json"];

export function requirePinned(revision, scope = "snapshot") {
  const paths = [...commonInputs, ...(scope === "snapshot" ? ["evals/cases", "evals/oracles", "evals/score.ts",
    "evals/snapshot-case.ts", "evals/snapshot-manifest.json", "evals/fixture.ts", "evals/run.ts"] : ["evals/lifecycle"])];
  assert.equal(git(["rev-parse", "HEAD"]), revision, "Use a clean checkout at the pinned revision");
  assert.equal(git(["status", "--porcelain", "--untracked-files=all", "--", ...paths]), "", "Commit inputs before collecting observations");
}

export async function selectionPlan(probeFile, scope) {
  const revision = git(["rev-parse", "HEAD"]);
  requirePinned(revision, scope);
  const capabilities = readJSON(probeFile);
  assert.equal(capabilities.provider, provider);
  const probes = new Map(capabilities.probes.map(p => [`${p.model}/${p.requestedEffort}`, p]));
  const profiles = [];
  if (capabilities.extension) assert(extensionModels.includes(capabilities.extension));
  for (const model of capabilities.extension ? [capabilities.extension] : models) {
    for (const requestedEffort of selections) {
      const evidence = probes.get(`${model}/${requestedEffort}`);
      if (evidence?.status !== "supported") continue;
      const effort = requestedEffort === "off" ? "none" : requestedEffort;
      assert.equal(evidence.effort, effort);
      assert(!evidence.responseModel || evidence.responseModel === model);
      profiles.push({ id: `${model}-${effort}`, provider, model, effort, requestedEffort, status: "supported" });
    }
  }
  if (capabilities.extension) assert(profiles.length && profiles.every(p => p.model === capabilities.extension), "Extension was not accepted");
  else assert(profiles.some(p => p.model === "gpt-6.1-sol" && p.effort === "high"), "Baseline selection was not accepted");
  assert(!(profiles.some(p => p.model === models[2]) && profiles.some(p => p.model === models[3])), "Terra fallback cannot replace a supported preferred Terra");
  const state = mkdtempSync(join(tmpdir(), "crawler-prompt-"));
  let promptVersion;
  try { promptVersion = (await piCheck(state, state)).version.split(":").slice(0, 2).join(":"); }
  finally { rmSync(state, { recursive: true, force: true }); }
  const build = { revision, crawler: crawlerBuild(), promptVersion, capabilitiesDigest: digest(readFileSync(probeFile)),
    tools: { node: process.version, git: git(["--version"]), typescript: readJSON(join(project, "node_modules/typescript/package.json")).version,
      pi: readJSON(join(project, "node_modules/@earendil-works/pi-coding-agent/package.json")).version } };
  return { build, profiles };
}

export async function makePlan(probeFile) {
  const { build, profiles } = await selectionPlan(probeFile, "snapshot");
  const { loadSnapshotCase } = await import("../snapshot-case.ts");
  const { scorerVersion } = await import("../score.ts");
  const manifest = readJSON(join(project, "evals/snapshot-manifest.json"));
  const cases = [];
  for (const { family, bug, control } of manifest.pairs) {
    for (const [kind, id] of [["bug", bug], ["control", control]]) {
      const dir = join(caseDirectory, id), label = loadSnapshotCase(dir);
      assert(/^[a-z0-9-]+$/.test(id) && !cases.some(c => c.id === id));
      const trial = prepareFixture(join(dir, "snapshot"));
      try {
        const labelDigest = digest(readFileSync(join(dir, "case.json")));
        const oracleDigest = label.oracle ? digest(readFileSync(join(project, "evals/oracles", label.oracle.file))) : null;
        cases.push({ id, pair: family, kind, expected: label.issues.length, revision: trial.revision, labelVersion: label.labelVersion,
          labelDigest, oracleDigest, labeling: label.labeling });
      } finally { trial.close(); }
    }
  }
  return { schemaVersion: 2, build: { ...build, scorerVersion, corpusVersion: manifest.corpusVersion,
    scorerDigest: digest(readFileSync(join(project, "evals/score.ts"))) }, cases, profiles };
}
