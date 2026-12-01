import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import ts from "typescript";
import { startWorker } from "../apps/worker/service.ts";
import { sourceChecks } from "../packages/checks/index.ts";
import { snapshot } from "../packages/git/snapshot.ts";
import type { CheckRun, Finding } from "../packages/plugin-api/index.ts";
import { prepareFixture } from "./fixture.ts";
import type { RecordV1 } from "./history.ts";
import { score, scorerVersion, type Label } from "./score.ts";

const project = fileURLToPath(new URL("../", import.meta.url));
function build() {
  const hash = createHash("sha256");
  const inputs = ["package-lock.json"];
  for (const dir of ["apps/worker", "packages/agent", "packages/core", "packages/checks", "packages/git", "packages/memory", "packages/plugin-api", "packages/protocol"]) {
    for (const entry of readdirSync(join(project, dir), { recursive: true, withFileTypes: true })) {
      if (entry.isFile() && /\.(ts|mjs|yaml)$/.test(entry.name)) inputs.push(relative(project, join(entry.parentPath, entry.name)));
    }
  }
  for (const path of inputs.sort()) hash.update(path.replaceAll("\\", "/") + "\0").update(readFileSync(join(project, path))).update("\0");
  return `sha256:${hash.digest("hex")}`;
}

async function observe(cases: string, caseId: string, phase: string, buildId: string): Promise<RecordV1> {
  const directory = join(cases, caseId);
  const label: Label = JSON.parse(readFileSync(join(directory, "case.json"), "utf8"));
  if (label.schemaVersion !== 1 || !["exhaustive", "partial"].includes(label.labeling) ||
      !Array.isArray(label.issues) || !Array.isArray(label.testFiles) || !label.testFiles.length)
    throw new Error(`Invalid v1 case: ${caseId}`);
  const trial = prepareFixture(join(directory, "snapshot"));
  try {
    const source = snapshot(trial.directory, trial.revision);
    if (!label.testFiles.every(path => source.files().includes(path))) throw new Error("Contract test missing from snapshot");
    // Keep the worker's temporary checkout/control state outside the subject.
    const worker = await startWorker(join(trial.root, "worker.sqlite"), 0, sourceChecks, !label.localOnly);
    try {
      async function api(route: string, body?: unknown) {
        const response = await fetch(worker.url + route, body === undefined ? {} : {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
        });
        if (!response.ok) throw new Error(`Worker ${route}: ${response.status}`);
        return response.json();
      }
      const repo = (await api("/v1/repositories", { directory: trial.directory })).id;
      const { id } = await api("/v1/check-runs", { repo, check: label.check });
      const run: CheckRun = await api(`/v1/check-runs/${id}`);
      const findings: Finding[] = await api(`/v1/findings?run=${id}`);
      if (run.repo !== repo || run.id !== id) throw new Error("Worker returned an unrelated run");
      // Run the fixture's independent contract after inspection; no test-side state enters the reader.
      const args = ["--test", "--test-reporter=tap", "--", ...label.testFiles];
      // The inspector itself has no model or network tools. Keep fixture-owned test
      // code off the network too, or record setup as incomplete if the OS can't.
      const test = label.localOnly
        ? spawnSync("unshare", ["--user", "--map-root-user", "--net", "--", process.execPath, ...args],
          { cwd: trial.directory, encoding: "utf8", maxBuffer: Infinity, env: { PATH: process.env.PATH, HOME: trial.root } })
        : spawnSync(process.execPath, args, { cwd: trial.directory, encoding: "utf8", maxBuffer: Infinity });
      const contractTest = { files: label.testFiles, status: test.status,
        output: `${test.stdout ?? ""}${test.stderr ?? ""}${test.error?.message ?? ""}` };
      const paths = new Set([...label.issues.flatMap(i => i.anchors.map(a => a.path)),
        ...findings.flatMap(f => f.evidence.map(e => e.path))]);
      const sources = Object.fromEntries([...paths].filter(p => source.files().includes(p)).map(p => [p, source.read(p)]));
      const observation = { revision: trial.revision, run, findings, sources, contractTest };
      return { schemaVersion: 1, caseId, phase, label, scorerVersion, build: buildId, model: null, promptVersion: null,
        toolVersions: { node: process.version, typescript: ts.version, git: execFileSync("git", ["--version"], { encoding: "utf8" }).trim() },
        ...observation, score: score(label, observation) };
    } finally { await worker.close(); }
  } finally { trial.close(); }
}

const { values } = parseArgs({ options: {
  cases: { type: "string", default: join(project, "evals/cases") }, phase: { type: "string", default: "trial" },
  out: { type: "string", default: ".local/eval.jsonl" },
} });
const rows: RecordV1[] = [];
const buildId = build();
for (const entry of readdirSync(values.cases!, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
  if (entry.isDirectory() && existsSync(join(values.cases!, entry.name, "case.json"))) {
    const row = await observe(values.cases!, entry.name, values.phase!, buildId);
    rows.push(row);
    console.log(JSON.stringify({ case: row.caseId, revision: row.revision, check: row.run.check,
      run: row.run.id, contract: row.contractTest.status, ...row.score }));
  }
}
if (!rows.length) throw new Error("No case directories found");
mkdirSync(dirname(resolve(values.out!)), { recursive: true, mode: 0o700 });
writeFileSync(values.out!, rows.map(r => JSON.stringify(r)).join("\n") + "\n", { mode: 0o600 });
if (rows.some(r => r.contractTest.status !== 0 || r.score.incomplete || r.score.missed.length ||
    r.score.falseAlarms.length || r.score.duplicates.length || r.score.unsupported.length)) process.exitCode = 1;
