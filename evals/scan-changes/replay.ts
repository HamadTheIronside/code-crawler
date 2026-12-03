import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { startWorker } from "../../apps/worker/service.ts";
import type { Trial } from "../lifecycle/types.ts";
import { chargeHistory } from "./fixture.ts";

// Only import from the named per-scenario archival directories. Never open a live worker DB.
const [priorMatrix, solMatrix, out] = process.argv.slice(2);
if (!out) throw new Error("Usage: node evals/scan-changes/replay.ts FROZEN_HISTORY_DIR FROZEN_SOL62_HISTORY_DIR NEW_OUTPUT_DIR");
mkdirSync(out, { mode: 0o700 });
const plan = JSON.parse(readFileSync(new URL("./cases.json", import.meta.url), "utf8"));
const rows = [];
for (const [model, efforts] of Object.entries(plan.profiles) as [string, string[]][]) {
  for (const effort of efforts) {
    for (const scenario of plan.scenarios as string[]) {
      const start = performance.now();
      const path = join(model === "gpt-6.2-sol" ? solMatrix : priorMatrix, `${model}-${effort}`, scenario, "1/replay");
      const bytes = readFileSync(join(path, "result.json"));
      const { trial, fingerprint }: { trial: Trial; fingerprint: string } = JSON.parse(bytes.toString());
      assert.equal(trial.scenario, scenario); assert.equal(fingerprint, plan.sourceFingerprint);
      assert.equal(trial.profile?.provider, "openai-codex"); assert.equal(trial.profile.model, model);
      const now = trial.stages.at(-1)!;
      const prev = trial.stages.findLast(s => s.run && s.run.revision !== now.run!.revision);
      const runs = [...new Map(trial.stages.flatMap(s => s.run ? [[s.run.id, s.run] as const] : [])).values()];
      const turns = runs.flatMap(r => r.agent?.turns ?? []);
      assert.ok(turns.some(t => t.provider === "openai-codex" && t.model === model && t.effort === effort));
      const repo = now.watch!.repo;
      const temp = mkdtempSync(join(tmpdir(), "compare-saved-"));
      const scratch = join(temp, "worker.sqlite");
      // Start empty: no watch is scheduled. Import only saved records, after startup.
      const worker = await startWorker(scratch, 0, [], false);
      const copy = new DatabaseSync(scratch), original = new DatabaseSync(join(path, "state/worker.sqlite"), { readOnly: true });
      try {
        for (const table of ["repositories", "watches", "runs", "jobs", "active_checks", "findings", "issues", "run_corrections", "tag_edits"]) {
          for (const row of original.prepare(`SELECT * FROM ${table} ORDER BY rowid`).iterate()) {
            if (table === "repositories") row.directory = temp;
            if (table === "watches") row.source = temp;
            const keys = Object.keys(row);
            copy.prepare(`INSERT INTO ${table}(${keys.join(",")}) VALUES (${keys.map(() => "?")})`).run(...Object.values(row));
          }
        }
        const read = async (p: string) => {
          const r = await fetch(worker.url + "/v1/" + p); return { status: r.status, data: await r.json() };
        };
        const count = () => copy.prepare("SELECT sum(attempts) AS attempts,(SELECT count(*) FROM runs) AS runs FROM jobs").get();
        const before = count();
        const issues = (await read(`issues?repo=${repo}`)).data;
        const existingReads = issues.length === now.issues.length && (await read(`check-runs/${now.run!.id}`)).data.id === now.run!.id &&
          (await read(`findings?run=${now.run!.id}`)).data.length === now.findings.length;
        const endpoint = `scan-changes?repo=${repo}`;
        const a = await read(endpoint), b = await read(endpoint);
        const absent = a.status === 404 && a.data.error === "Unknown operation";
        const check = a.data.checks?.find((c: any) => c.check === now.run!.check);
        const refs = a.data.revision === now.sha && a.data.previousRevision === (prev?.run?.revision ?? null) &&
          check?.current?.run === now.run!.id && (check?.previous?.run ?? null) === (prev?.run?.id ?? null);
        const expected = new Map<string, { kind: string; before: unknown; after: unknown; tags: string[] }>();
        if (prev && prev.run?.status === "completed" && now.run!.status === "completed") {
          for (const issue of now.issues) {
            const key = issue.finding.key, current = now.findings.find(f => f.key === key), old = prev.findings.find(f => f.key === key);
            const known = prev.issues.some(i => i.id === issue.id);
            const kind = current ? old ? "still-open" : known ? "seen-again" : "new" :
              issue.status === "corrected" && issue.correctedAt === now.sha ? "corrected" :
              issue.status === "needs recheck" ? "unconfirmed" : undefined;
            if (kind) expected.set(issue.id, { kind, before: old?.evidence ?? (current ? [] : issue.finding.evidence),
              after: current?.evidence ?? issue.resolutionEvidence, tags: issue.finding.tags });
          }
        }
        const items: any[] = check?.items ?? [];
        const transitions = items.length === expected.size && items.every(i => expected.get(i.issue)?.kind === i.kind) &&
          new Set(items.map(i => i.issue)).size === items.length && check?.status === (prev ? "compared" : "first");
        const equal = (x: any, y: any) => JSON.stringify(x) === JSON.stringify(y);
        const evidence = transitions && items.every(i => equal(i.before, expected.get(i.issue)!.before) &&
          equal(i.after, expected.get(i.issue)!.after) && equal(i.tags, expected.get(i.issue)!.tags));
        const quiet = equal(a, b) && equal(count(), before);
        const score = (value: boolean) => absent ? "absent" : a.status === 200 && value ? "pass" : "fail";
        assert.ok(existingReads && quiet, "Saved-data control failed");
        rows.push({ model, effort, selectedEffort: trial.profile.effort, route: "openai-codex", scenario,
          input: createHash("sha256").update(bytes).digest("hex"), originBuild: trial.build,
          priorRecordedTokens: turns.every(t => t.tokens !== null) ? turns.reduce((n, t) => n + t.tokens!, 0) : null,
          priorRecordedMs: runs.every(r => r.agent?.elapsedMs !== undefined) ? runs.reduce((n, r) => n + r.agent!.elapsedMs!, 0) : null,
          observedEfforts: [...new Set(turns.map(t => t.effort))], responseModels: [...new Set(turns.map(t => t.responseModel))],
          oldIssues: prev?.issues.length ?? null, issues: now.issues.length, expectedItems: expected.size, http: a.status,
          refs: score(refs), transitions: score(transitions), evidence: score(evidence), repeatRead: score(quiet), existingReads, elapsedMs: performance.now() - start });
      } finally { original.close(); copy.close(); await worker.close(); rmSync(temp, { recursive: true, force: true }); }
    }
  }
}

const controls: { stage: string; http: number; coverage: string | null; items: string[] | null; issues: string[]; entries: number; score: string }[] = [];
const control = await chargeHistory();
try {
  const route = `scan-changes?repo=${control.repo}`;
  const capture = async (stage: string, coverage: string, expected: string[]) => {
    const r = await control.api(route), issues = (await control.api(`issues?repo=${control.repo}`)).data;
    const actual = r.data.checks?.[0], items = actual?.items.map((i: any) => i.kind).sort() ?? null;
    controls.push({ stage, http: r.status, coverage: r.data.checks?.[0]?.status ?? null,
      items, score: r.status === 404 && r.data.error === "Unknown operation" ? "absent" :
        actual?.status === coverage && JSON.stringify(items) === JSON.stringify(expected.sort()) ? "pass" : "fail",
      issues: issues.map((i: any) => i.status).sort(), entries: control.entries() });
  };
  const changes = ["new", "still-open", "corrected", "unconfirmed"];
  await capture("first", "first", []);
  await control.next(true); await capture("partial", "partial", []);
  await control.retry(); await capture("complete", "compared", changes);
  await control.poll(); await capture("unchanged", "compared", changes);
  await control.restart(); await capture("restart", "compared", changes);
  await control.rewind(); await capture("rewind", "compared", ["seen-again", "seen-again", "still-open", "unconfirmed"]);
  await control.restart("version-change"); await capture("changed-version", "partial", []);
} finally { await control.close(); }
const output = { version: plan.version, build: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  mode: "archived Pi records, deterministic worker reads; zero new model calls", rows, controls };
writeFileSync(join(out, "results.json"), JSON.stringify(output, null, 2) + "\n", { mode: 0o600 });
console.log(JSON.stringify({ cases: rows.length, statuses: rows.reduce<Record<string, number>>((acc, r) => {
  acc[r.refs] = (acc[r.refs] ?? 0) + 1; return acc;
}, {}), controls }));
if (rows.some(r => [r.refs, r.transitions, r.evidence, r.repeatRead].includes("fail")) || controls.some(c => c.score === "fail"))
  process.exitCode = 1;
