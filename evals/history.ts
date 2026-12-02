import { readFileSync } from "node:fs";
import { isDeepStrictEqual as equal } from "node:util";
import { score, scorerVersion, type Label, type Observation } from "./score.ts";
import type { EvalProfile } from "./profiles.ts";

export interface RecordV1 extends Observation {
  schemaVersion: 1;
  caseId: string;
  phase: string;
  label: Label;
  scorerVersion: string;
  corpusVersion?: string;
  build: string;
  toolVersions: Record<string, string>;
  model: string | null;
  profile?: Omit<EvalProfile, "cases">;
  evaluatedCheck?: string;
  promptVersion: string | null;
  contractTest: { files: string[]; status: number | null; output: string };
  score: ReturnType<typeof score>;
}

export function readHistory(path: string) {
  return readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map(line => {
    const record = JSON.parse(line) as RecordV1;
    if (record.schemaVersion !== 1) throw new Error("Unsupported observation format");
    return record;
  });
}

function side(row: RecordV1) {
  const trace = row.run.agent;
  const turns = trace?.turns ?? [];
  const uniform = (values: (string | null)[]) => values.length && values.every(v => v === values[0]) ? values[0] : null;
  const routed = uniform(turns.map(t => t.provider && t.model ? `${t.provider}/${t.model}` : null));
  const effort = uniform(turns.map(t => t.effort));
  return {
    profile: row.profile ?? null, run: row.run.id, status: row.run.status, revision: row.revision, build: row.build,
    runtime: trace?.runtime ?? null,
    model: trace ? routed : row.model, responseModel: uniform(turns.map(t => t.responseModel)),
    effectiveModel: uniform(turns.map(t => t.provider && t.model ? `${t.provider}/${t.responseModel ?? t.model}` : null)),
    effort, effortState: trace?.unsupportedEffort ? "unsupported" : effort === null ? "unknown" : "observed",
    elapsedMs: trace?.elapsedMs ?? null,
    tokens: turns.length && turns.every(t => t.tokens !== null) ? turns.reduce((n, t) => n + t.tokens!, 0) : null,
    cleanControl: row.label.labeling === "exhaustive" && !row.label.issues.length,
    recordedScorer: row.scorerVersion, comparisonScorer: scorerVersion,
    recordedScore: row.score, corpusVersion: row.corpusVersion ?? null,
    score: score({ ...row.label, check: row.evaluatedCheck ?? row.label.check }, row),
  };
}

function selection(row: RecordV1) {
  return row.profile ? [row.profile.provider, row.profile.model, row.profile.effort ?? null] : row.model;
}

export function compare(before: RecordV1[], after: RecordV1[], mode: "builds" | "profiles" = "builds") {
  const index = (rows: RecordV1[]) => {
    const result = new Map(rows.map(row => [row.caseId, row]));
    if (result.size !== rows.length) throw new Error("Expected one observation per case in each phase");
    return result;
  };
  const a = index(before), b = index(after);
  return [...new Set([...a.keys(), ...b.keys()])].sort().map(caseId => {
    const old = a.get(caseId), now = b.get(caseId);
    const left = old && side(old), right = now && side(now);
    const sides = { caseId, left: left ?? null, right: right ?? null };
    const unmatched = (reason: string) => ({ ...sides, status: "non-comparable" as const, reason });
    if (!old || !now || !left || !right) return unmatched(old ? "Only in first history" : "Only in second history");
    if (old.revision !== now.revision || !equal(old.label, now.label) || old.evaluatedCheck !== now.evaluatedCheck)
      return unmatched("Changed revision, label or evaluated check");
    if (old.corpusVersion !== now.corpusVersion || old.scorerVersion !== now.scorerVersion)
      return unmatched("Changed corpus or recorded scorer");
    const changed = ["build", "toolVersions", "model", "promptVersion", "scorerVersion"].filter(k =>
      !equal(old[k as keyof RecordV1], now[k as keyof RecordV1]));
    if (old.run.checkVersion !== now.run.checkVersion) changed.push("checkVersion");
    const previous = left.score, current = right.score;
    if (mode === "profiles" && (old.build !== now.build || !equal(old.toolVersions, now.toolVersions) ||
        old.promptVersion !== now.promptVersion)) return unmatched("Profile comparison requires the same build, tools, prompt and scorer");
    if (previous.incomplete || current.incomplete || old.contractTest.status !== 0 || now.contractTest.status !== 0)
      return { ...sides, status: "incomplete" as const, changed, before: old.run.status, after: now.run.status };
    if ([previous, current].some(s => "needsAdjudication" in s && Array.isArray(s.needsAdjudication) && s.needsAdjudication.length))
      return { ...sides, status: "pending" as const, changed, reason: "Claim needs adjudication under the common scorer" };
    if (mode === "profiles") {
      if (!old.profile || !now.profile || !left.effectiveModel || !right.effectiveModel) return unmatched("Missing profile or consistent observed model");
      for (const s of [left, right]) {
        if (s.model !== `${s.profile!.provider}/${s.profile!.model}`) return unmatched("Observed route differs from request");
        if (s.profile!.effort && s.effortState !== "observed") return unmatched("Requested effort not verified");
      }
      if (left.effectiveModel === right.effectiveModel && left.effort === right.effort)
        return unmatched("No distinct observed model or effort");
    } else if (!equal(selection(old), selection(now)) || left.model !== right.model ||
        left.responseModel !== right.responseModel || left.effort !== right.effort)
      return unmatched("Build comparison requires the same model and effort profile");
    const minus = (left: string[], right: string[]) => {
      const remaining = right.slice();
      return left.filter(id => {
        const i = remaining.indexOf(id);
        if (i < 0) return true;
        remaining.splice(i, 1); return false;
      });
    };
    return { ...sides, status: "comparable" as const, changed, lostHits: minus(previous.hits, current.hits),
      gainedHits: minus(current.hits, previous.hits), newFalseAlarms: minus(current.falseAlarms, previous.falseAlarms),
      gainedGrounded: minus(current.grounded, previous.grounded), lostGrounded: minus(previous.grounded, current.grounded),
      removedFalseAlarms: minus(previous.falseAlarms, current.falseAlarms),
      before: previous, after: current };
  });
}
