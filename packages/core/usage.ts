import type { DatabaseSync } from "node:sqlite";
import type { CheckRun, UsageActivity, UsageMetric, UsageProfile, UsageReport } from "../protocol/client.ts";
import { legacyUsage } from "../agent/legacy-usage.ts";

const metric = (): UsageMetric => ({ value: null, observed: 0 });
const activity = (): UsageActivity => ({ attempts: 0, completed: 0, failed: 0, incomplete: 0, elapsedMs: metric() });

function observe(target: UsageMetric, value: number | null | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return;
  target.value = (target.value ?? 0) + value;
  target.observed++;
}

type Receipt = Omit<CheckRun, "examined" | "diagnostics">;
function count(target: UsageActivity, run: Receipt) {
  target.attempts++;
  target[run.executionFailed ? "failed" : run.status]++;
  observe(target.elapsedMs, run.elapsedMs ?? run.agent?.elapsedMs);
}

export function usageReader(db: DatabaseSync, state: string) {
  // Only immutable observations from verified legacy receipts are cached.
  const history = new Map<string, NonNullable<ReturnType<typeof legacyUsage>>>();
  const receipts = db.prepare(`SELECT json_object('id',id,'repo',repo,
    'revision',record->'$.revision','check',record->'$.check','checkVersion',record->'$.checkVersion',
    'status',record->'$.status','executionFailed',record->'$.executionFailed','startedAt',record->'$.startedAt',
    'elapsedMs',record->'$.elapsedMs','agent',record->'$.agent','skill',record->'$.skill') AS summary
    FROM runs WHERE repo=? ORDER BY rowid`);
  return (repo: string, from: string | null, to: string | null): UsageReport => {
    const report: UsageReport = { repo, from, to, undated: 0, datedBySubmission: 0, investigations: 0,
      pi: activity(), worker: activity(), turns: metric(), requests: metric(), profiles: [], checks: [],
      tokens: { input: metric(), output: metric(), cacheRead: metric(), cacheWrite: metric(), total: metric() } };
    const profiles = new Map<string, UsageProfile>(), checks = new Map<string, UsageActivity>();
    const investigations = new Set<string>(), previous = new Map<string, string>();
    const providerCost = metric();
    for (const row of receipts.iterate(repo)) {
      const run: Receipt = JSON.parse(String(row.summary));
      const pi = run.check === "pi-review" || !!run.skill;
      const investigation = JSON.stringify([run.check, run.revision, run.checkVersion]);
      let start = run.startedAt;
      let bySubmission = false;
      if (pi) {
        if (start == null && run.agent?.runtime === "pi") {
          const legacy = history.get(run.id) ?? legacyUsage(state, run, previous.get(investigation));
          if (legacy) {
            history.set(run.id, legacy);
            start = legacy.startedAt;
            run.agent.turns = legacy.turns;
            bySubmission = true;
          }
        }
        previous.set(investigation, run.id);
      }
      if (start == null) {
        report.undated++;
        if (from || to) continue;
      } else {
        const day = new Date(start).toISOString().slice(0, 10);
        if ((from && day < from) || (to && day > to)) continue;
        if (bySubmission) report.datedBySubmission++;
      }
      if (!pi) {
        const group = checks.get(run.check) ?? activity();
        checks.set(run.check, group);
        count(group, run);
        count(report.worker, run);
        continue;
      }
      investigations.add(investigation);
      count(report.pi, run);
      if (!run.agent) continue;
      observe(report.requests, run.agent.requests);
      let observedTurns = 0;
      for (const turn of run.agent.turns) {
        // A pre-response error can produce an assistant placeholder. A
        // requested effort alone does not establish a model response.
        if (!turn.provider && !turn.model && !turn.responseModel && turn.tokens == null && turn.providerCostUsd == null) continue;
        observedTurns++;
        for (const k of ["input", "output", "cacheRead", "cacheWrite"] as const) observe(report.tokens[k], turn[k]);
        observe(report.tokens.total, turn.tokens);
        observe(providerCost, turn.providerCostUsd);
        const { provider, model, responseModel, requestedEffort, effort } = turn;
        const identity = { provider, model, responseModel, requestedEffort, effort };
        const key = JSON.stringify(identity);
        const profile = profiles.get(key) ?? { ...identity, turns: 0, totalTokens: metric() };
        profile.turns++;
        observe(profile.totalTokens, turn.tokens);
        profiles.set(key, profile);
      }
      observe(report.turns, observedTurns);
    }
    report.investigations = investigations.size;
    report.profiles = [...profiles.values()].sort((a, b) => b.turns - a.turns);
    report.checks = [...checks].map(([check, activity]) => ({ check, activity })).sort((a, b) =>
      b.activity.attempts - a.activity.attempts || a.check.localeCompare(b.check));
    if (providerCost.observed) report.providerCostUsd = providerCost;
    return report;
  };
}

export function validUsageDate(s: string | null) {
  if (s === null) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const date = new Date(s + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === s;
}
