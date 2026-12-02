import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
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
import { loadProfile, type EvalProfile } from "./profiles.ts";
import { piCheck } from "../packages/agent/inspect.ts";
import type { ListWatches200Item } from "../packages/protocol/client.ts";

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

async function observe(cases: string, caseId: string, phase: string, buildId: string, profile?: EvalProfile, allowRemoteLocalCases = false): Promise<RecordV1> {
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
    const checks = profile ? [await piCheck(trial.root, undefined, profile, label.localOnly && !allowRemoteLocalCases)] : sourceChecks;
    const target = profile ? checks[0].id : label.check;
    const worker = await startWorker(join(trial.root, "worker.sqlite"), 0, checks, !label.localOnly);
    try {
      async function api(route: string, body?: unknown) {
        const response = await fetch(worker.url + route, body === undefined ? {} : {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
        });
        if (!response.ok) throw new Error(`Worker ${route}: ${response.status}`);
        return response.json();
      }
      const repo = profile ? (await api("/v1/watches", { source: trial.directory })).id
        : (await api("/v1/repositories", { directory: trial.directory })).id;
      // Wait through ordinary short HTTP requests; no single request bounds investigation time.
      // Read the stored run. An explicit check request would retry an incomplete investigation.
      let id: string | null | undefined = profile ? null : (await api("/v1/check-runs", { repo, check: target })).id;
      let cursor = "";
      while (!id) {
        const watch = (await api("/v1/watches") as ListWatches200Item[]).find(w => w.repo === repo);
        id = watch?.current.find(j => j.checkId === target)?.lastRun;
        if (id) break;
        if (watch?.diagnostic || (watch?.lastGit && !watch.current.some(j => j.checkId === target)))
          throw new Error(watch.diagnostic ?? `No ${target} job at ${trial.revision}`);
        ({ cursor } = await api(`/v1/changes?since=${encodeURIComponent(cursor)}`));
      }
      if (!id) throw new Error(`No recorded ${target} job at ${trial.revision}`);
      const run: CheckRun = await api(`/v1/check-runs/${id}`);
      const findings: Finding[] = await api(`/v1/findings?run=${id}`);
      if (run.repo !== repo || run.id !== id || run.check !== target || run.revision !== trial.revision)
        throw new Error("Worker returned an unrelated run");
      // Run the fixture's independent contract after inspection; no test-side state enters the reader.
      const args = ["--test", "--test-reporter=tap", "--", ...label.testFiles];
      // Keep local-only fixture test code off the network, independently of the chosen investigator.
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
      const models = new Set(run.agent?.turns.map(t => t.provider && t.model ? `${t.provider}/${t.model}` : null));
      return { schemaVersion: 1, caseId, phase, label, scorerVersion, build: buildId,
        ...(profile ? { profile: { name: profile.name, provider: profile.provider, model: profile.model, effort: profile.effort }, evaluatedCheck: target } : {}),
        model: models.size === 1 ? [...models][0] : null, promptVersion: profile ? run.checkVersion.split(":").slice(0, 2).join(":") : null,
        toolVersions: { node: process.version, typescript: ts.version, git: execFileSync("git", ["--version"], { encoding: "utf8" }).trim() },
        ...observation, score: score({ ...label, check: target }, observation) };
    } finally { await worker.close(); }
  } finally { trial.close(); }
}

const { values } = parseArgs({ options: {
  cases: { type: "string", default: join(project, "evals/cases") }, phase: { type: "string", default: "trial" },
  out: { type: "string" }, profiles: { type: "string" }, profile: { type: "string" }, "allow-remote-local-cases": { type: "boolean" },
} });
if (!!values.profiles !== !!values.profile) throw new Error("Supply both --profiles FILE and --profile NAME to run a Pi profile");
const profile = values.profiles && values.profile ? loadProfile(values.profiles, values.profile) : undefined;
const rows: RecordV1[] = [];
const buildId = build();
const available = readdirSync(values.cases!, { withFileTypes: true })
  .filter(e => e.isDirectory() && existsSync(join(values.cases!, e.name, "case.json"))).map(e => e.name).sort();
const cases = profile?.cases ?? available;
for (const id of cases) if (!available.includes(id)) throw new Error(`Unknown case: ${id}`);
if (!cases.length) throw new Error("No case directories found");
const out = resolve(values.out ?? (profile ? `.local/eval-${Date.now()}.jsonl` : ".local/eval.jsonl"));
mkdirSync(dirname(out), { recursive: true, mode: 0o700 });
if (profile) writeFileSync(out, "", { flag: "wx", mode: 0o600 });
for (const caseId of cases) {
  const row = await observe(values.cases!, caseId, values.phase!, buildId, profile, values["allow-remote-local-cases"]);
  rows.push(row);
  if (profile) appendFileSync(out, JSON.stringify(row) + "\n");
  console.log(JSON.stringify({ case: row.caseId, revision: row.revision, check: row.run.check,
    run: row.run.id, contract: row.contractTest.status, ...row.score }));
}
if (!profile) writeFileSync(out, rows.map(r => JSON.stringify(r)).join("\n") + "\n", { mode: 0o600 });
console.log(`History: ${out}`);
if (rows.some(r => r.contractTest.status !== 0 || r.score.incomplete || r.score.missed.length ||
    r.score.falseAlarms.length || r.score.duplicates.length || r.score.unsupported.length)) process.exitCode = 1;
