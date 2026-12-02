import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Label } from "./score.ts";

export function snapshotCorpusVersion(casesDirectory: string): string | undefined {
  const manifest = join(dirname(resolve(casesDirectory)), "snapshot-manifest.json");
  if (!existsSync(manifest)) return;
  const { corpusVersion } = JSON.parse(readFileSync(manifest, "utf8"));
  if (typeof corpusVersion !== "string" || !corpusVersion) throw new Error("Missing snapshot corpus version");
  return corpusVersion;
}

export function loadSnapshotCase(directory: string): Label {
  const label: Label = JSON.parse(readFileSync(join(directory, "case.json"), "utf8"));
  if (label.schemaVersion !== 1 || !["exhaustive", "partial"].includes(label.labeling) ||
      !Array.isArray(label.issues) || !Array.isArray(label.testFiles) ||
      (label.oracle ? !/^[a-z0-9-]+\.mjs$/.test(label.oracle.file) || !("expected" in label.oracle) ||
        !label.requiredReads?.length || label.testFiles.length > 0 : !label.testFiles.length))
    throw new Error(`Invalid snapshot case: ${basename(directory)}`);
  return label;
}

export function runSnapshotContract(directory: string, trial: { directory: string; root: string }, label: Label) {
  const oracle = label.oracle;
  const path = oracle && join(dirname(dirname(resolve(directory))), "oracles", oracle.file);
  const args = path ? [path] : ["--test", "--test-reporter=tap", "--", ...label.testFiles];
  // The evaluator supplies the subject only. Neither expected results nor case names
  // are arguments or environment variables to the probe; the two sides run identically.
  const env = { PATH: process.env.PATH, HOME: trial.root, LC_ALL: "C", GIT_CONFIG_NOSYSTEM: "1",
    ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) };
  const child = label.localOnly
    ? spawnSync("unshare", ["--user", "--map-root-user", "--net", "--", process.execPath, ...args],
      { cwd: trial.directory, encoding: "utf8", env, maxBuffer: Infinity })
    : spawnSync(process.execPath, args, { cwd: trial.directory, encoding: "utf8", env, maxBuffer: Infinity });
  let output = `${child.stdout ?? ""}${child.stderr ?? ""}${child.error?.message ?? ""}`;
  let status = child.status;
  if (oracle && status === 0) {
    try {
      if (!isDeepStrictEqual(JSON.parse(child.stdout), oracle.expected)) {
        status = 1;
        output += `Unexpected probe result; expected ${JSON.stringify(oracle.expected)}\n`;
      }
    } catch { status = 1; output += "Probe did not emit a single JSON value\n"; }
  }
  return { files: oracle ? [`oracles/${oracle.file}`] : label.testFiles, status, output };
}
