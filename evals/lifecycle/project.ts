import { readFileSync } from "node:fs";
import { manifest } from "./fixture.ts";
import { scoreTrial } from "./score.ts";
import type { Trial } from "./types.ts";

export function publicResult(trial: Trial, score: ReturnType<typeof scoreTrial>, fingerprint: string) {
  const runs = [...new Map(trial.stages.flatMap(s => s.run ? [[s.run.id, s.run] as const] : [])).values()];
  const turns = runs.flatMap(r => r.agent?.turns ?? []);
  const distinct = <T>(values: T[]) => [...new Set(values)];
  const tokens = turns.length && turns.every(t => t.tokens !== null) ? turns.reduce((n, t) => n + t.tokens!, 0) : null;
  return {
    scenario: trial.scenario, origin: trial.origin, profile: trial.profile, build: trial.build,
    corpusVersion: trial.corpusVersion, scorerVersion: score.scorerVersion, fingerprint, status: score.status,
    attempted: trial.stages.some(s => s.checkEntries > 0),
    completed: trial.stages.length === manifest.scenarios.find(s => s.id === trial.scenario)!.revisions.flatMap(r => r.actions).length,
    metrics: score.metrics, counts: score.counts, revisions: trial.revisions.map(r => r.sha),
    versions: distinct(runs.map(r => r.checkVersion)),
    observed: { routes: distinct(turns.map(t => t.model && t.provider ? `${t.provider}/${t.model}` : null)),
      responseModels: distinct(turns.map(t => t.responseModel)), efforts: distinct(turns.map(t => t.effort)),
      tokens, elapsedMs: runs.length && runs.every(r => r.agent?.elapsedMs !== undefined) ?
        runs.reduce((n, r) => n + r.agent!.elapsedMs!, 0) : null,
      unsupportedEfforts: distinct(runs.flatMap(r => r.agent?.unsupportedEffort ? [r.agent.unsupportedEffort] : [])) },
  };
}
if (import.meta.main) {
  const paths = process.argv.slice(2);
  if (!paths.length) throw new Error("Usage: node evals/lifecycle/project.ts PATH/result.json [...]");
  console.log(JSON.stringify(paths.map(path => {
    const { trial, score, fingerprint } = JSON.parse(readFileSync(path, "utf8"));
    return publicResult(trial, score, fingerprint);
  }), null, 2));
}
