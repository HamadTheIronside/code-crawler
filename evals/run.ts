import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import ts from "typescript";
import { startWorker } from "../apps/worker/service.ts";
import { sourceChecks } from "../packages/checks/index.ts";
import { snapshot } from "../packages/git/snapshot.ts";
import type { CheckRun, Finding } from "../packages/plugin-api/index.ts";
import { prepareFixture } from "./fixture.ts";
import type { RecordV1 } from "./history.ts";
import { score, scorerVersion } from "./score.ts";
import { loadSnapshotCase, runSnapshotContract, snapshotCorpusVersion } from "./snapshot-case.ts";
import { crawlerBuild } from "./build.ts";
import { loadProfile, type EvalProfile } from "./profiles.ts";
import { piCheck } from "../packages/agent/inspect.ts";
import type { ListWatches200Item } from "../packages/protocol/client.ts";

const project = fileURLToPath(new URL("../", import.meta.url));
export async function observe(cases: string, caseId: string, phase: string, buildId: string, profile?: EvalProfile,
  allowRemoteLocalCases = false, corpusVersion?: string, preserveFailure?: (state: string) => void, allowRegistry?: boolean): Promise<RecordV1> {
  const directory = join(cases, caseId);
  const label = loadSnapshotCase(directory);
  const trial = prepareFixture(join(directory, "snapshot"));
  try {
    const source = snapshot(trial.directory, trial.revision);
    // Keep the worker's temporary checkout/control state outside the subject.
    const checks = profile ? [await piCheck(trial.root, undefined, profile, label.localOnly && !allowRemoteLocalCases)] : sourceChecks;
    const target = profile ? checks[0].id : label.check;
    const worker = await startWorker(join(trial.root, "worker.sqlite"), 0, checks, allowRegistry ?? !label.localOnly);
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
      const contractTest = runSnapshotContract(directory, trial, label);
      if (run.status !== "completed") preserveFailure?.(trial.root);
      const paths = new Set([...label.issues.flatMap(i => i.anchors.map(a => a.path)),
        ...findings.flatMap(f => f.evidence.map(e => e.path))]);
      const sources = Object.fromEntries([...paths].filter(p => source.files().includes(p)).map(p => [p, source.read(p)]));
      const observation = { revision: trial.revision, run, findings, sources, contractTest };
      const models = new Set(run.agent?.turns.map(t => t.provider && t.model ? `${t.provider}/${t.model}` : null));
      return { schemaVersion: 1, caseId, phase, label, scorerVersion, corpusVersion, build: buildId,
        ...(profile ? { profile: { name: profile.name, provider: profile.provider, model: profile.model, effort: profile.effort }, evaluatedCheck: target } : {}),
        model: models.size === 1 ? [...models][0] : null, promptVersion: profile ? run.checkVersion.split(":").slice(0, 2).join(":") : null,
        toolVersions: { node: process.version, typescript: ts.version, git: execFileSync("git", ["--version"], { encoding: "utf8" }).trim() },
        ...observation, score: score({ ...label, check: target }, observation) };
    } finally { await worker.close(); }
  } finally { trial.close(); }
}

async function main() {
  const { values } = parseArgs({ options: {
    cases: { type: "string", default: join(project, "evals/cases") }, phase: { type: "string", default: "trial" },
    out: { type: "string" }, profiles: { type: "string" }, profile: { type: "string" }, "allow-remote-local-cases": { type: "boolean" },
  } });
  if (!!values.profiles !== !!values.profile) throw new Error("Supply both --profiles FILE and --profile NAME to run a Pi profile");
  const profile = values.profiles && values.profile ? loadProfile(values.profiles, values.profile) : undefined;
  const rows: RecordV1[] = [];
  const buildId = crawlerBuild();
  const corpusVersion = snapshotCorpusVersion(values.cases!);
  const available = readdirSync(values.cases!, { withFileTypes: true })
    .filter(e => e.isDirectory() && existsSync(join(values.cases!, e.name, "case.json"))).map(e => e.name).sort();
  const cases = profile?.cases ?? available;
  for (const id of cases) if (!available.includes(id)) throw new Error(`Unknown case: ${id}`);
  if (!cases.length) throw new Error("No case directories found");
  const out = resolve(values.out ?? (profile ? `.local/eval-${Date.now()}.jsonl` : ".local/eval.jsonl"));
  mkdirSync(dirname(out), { recursive: true, mode: 0o700 });
  if (profile) writeFileSync(out, "", { flag: "wx", mode: 0o600 });
  for (const caseId of cases) {
    const row = await observe(values.cases!, caseId, values.phase!, buildId, profile, values["allow-remote-local-cases"], corpusVersion);
    rows.push(row);
    if (profile) appendFileSync(out, JSON.stringify(row) + "\n");
    console.log(JSON.stringify({ case: row.caseId, revision: row.revision, check: row.run.check,
      run: row.run.id, contract: row.contractTest.status, ...row.score }));
  }
  if (!profile) writeFileSync(out, rows.map(r => JSON.stringify(r)).join("\n") + "\n", { mode: 0o600 });
  console.log(`History: ${out}`);
  if (rows.some(r => r.contractTest.status !== 0 || r.score.incomplete || ("needsAdjudication" in r.score &&
      Array.isArray(r.score.needsAdjudication) && r.score.needsAdjudication.length) || r.score.missed.length ||
      r.score.falseAlarms.length || r.score.duplicates.length || r.score.unsupported.length)) process.exitCode = 1;
}

if (import.meta.main) await main();
