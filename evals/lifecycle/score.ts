import type { Citation, Finding, Issue } from "../../packages/protocol/client.ts";
import type { Bug } from "./fixture.ts";
import type { Revision, Stage, Trial } from "./types.ts";

export const scorerVersion = "history-transitions-v1";
const dimensions = ["coverage", "detection", "attribution", "duplicates", "resolution", "reinstatement",
  "evidence", "recovery", "calls"] as const;
export type Dimension = typeof dimensions[number];
export interface Assertion {
  dimension: Dimension;
  criterion: string;
  sha: string;
  bug?: Bug;
  outcome: "passed" | "failed" | "incomplete";
  observed: string;
}
const bugs: Bug[] = ["weight", "zone"];
const field = { weight: "grams", zone: "zone" };
const replacement = { weight: "weight", zone: "region" };
const symbol = { weight: "weightGrams", zone: "deliveryZone" };
function affected(rev: Revision, bug: Bug) {
  return rev.contracts.some(c => !c.passed && (bug === "zone" ? c.probe === "zone" : c.probe.endsWith("-weight")));
}
function claimText(f: Finding) {
  // Exclude the free-form key and evidence excerpts: neither asserts what went wrong.
  return `${f.summary} ${JSON.stringify(f.claim)}`;
}
function matches(f: Finding, bug: Bug) {
  const text = claimText(f);
  const identifiesReader = f.claim.subject.symbol === symbol[bug] || text.includes(symbol[bug]);
  const namedField = new RegExp(`\\b${field[bug]}\\b`, "i").test(text);
  const consequence = /\b(missing|absent|undefined|nonexistent|renamed|does(?:n't| not) (?:return|exist)|no longer|not (?:present|exist|expos\w*))\b/i.test(text);
  return namedField && (identifiesReader || new RegExp(`\\b${replacement[bug]}\\b`, "i").test(text)) &&
    (consequence || (f.claim.kind === "missing-return-property" && f.claim.property === field[bug] && f.claim.callee === "encodeParcel"));
}
function grounded(c: Citation, rev: Revision) {
  const source = rev.sources[c.path];
  if (source === undefined || c.revision !== rev.sha || !Number.isInteger(c.start) || !Number.isInteger(c.end)) return false;
  const lines = source.replace(/\n$/, "").split("\n");
  return c.start >= 1 && c.end >= c.start && c.end <= lines.length && c.excerpt === lines.slice(c.start - 1, c.end).join("\n");
}
function evidenceFor(f: Finding, rev: Revision, bug: Bug) {
  return f.evidence.length > 0 && f.evidence.every(c => grounded(c, rev)) &&
    f.evidence.some(c => c.excerpt.includes(`return encodeParcel(parcel).${field[bug]};`)) &&
    f.evidence.some(c => c.path === "parcel.ts" && c.excerpt.includes(`${replacement[bug]}: parcel.`));
}
const rowsFor = (stage: Stage, bug: Bug) => stage.issues.filter(i => matches(i.finding, bug));
const ids = (rows: Issue[]) => rows.map(i => `${i.id}:${i.status}`).join(", ") || "none";
const openAt = (stage: Stage, bug: Bug) => rowsFor(stage, bug).filter(i => i.status === "open" && i.lastSeen === stage.sha);

export function scoreTrial(trial: Trial) {
  const assertions: Assertion[] = [];
  function record(dimension: Dimension, criterion: string, sha: string, ok: boolean | null, observed: string, bug?: Bug) {
    assertions.push({ dimension, criterion, sha, ...(bug ? { bug } : {}), outcome: ok === null ? "incomplete" : ok ? "passed" : "failed", observed });
  }
  const last = trial.stages.at(-1);
  const stored = last?.durable;
  const completed = new Map<string, Stage>();
  const interrupted = trial.stages.filter(s => s.action === "interrupt");
  let duplicateRecords = 0, unexpectedFindings = 0, missedReports = 0, missedResolutions = 0, spuriousResolutions = 0;
  for (const stage of trial.stages) {
    if (stage.run?.status === "completed" && stage.run.revision === stage.sha && !completed.has(stage.sha)) completed.set(stage.sha, stage);
  }
  let idleCheckEntries = 0, idleActions = 0;
  for (let i = 1; i < trial.stages.length; i++) {
    const prev = trial.stages[i - 1], now = trial.stages[i];
    if (prev.sha !== now.sha || prev.action === "interrupt" || !prev.run) continue;
    const delta = now.checkEntries - prev.checkEntries;
    idleActions++;
    idleCheckEntries += delta;
    record("calls", "unchanged poll/restart: no check entry and same receipt", now.sha,
      delta === 0 && !!now.run && prev.run.id === now.run.id && prev.durable.runs.length === now.durable.runs.length,
      `${now.action}: ${delta} entries; ${prev.run.id} → ${now.run?.id ?? "none"}`);
  }
  for (const stop of interrupted) {
    const retry = trial.stages.find(s => s.sha === stop.sha && s.action === "restart");
    const before = stop.durable.jobs.find(j => j.revision === stop.sha), after = retry?.durable.jobs.find(j => j.revision === stop.sha);
    record("recovery", "worker died with a durable running job and no partial verdict", stop.sha,
      before?.status === "running" && before.attempts === 1 && !before.lastRun && !stop.durable.runs.length &&
      !stop.durable.issues && !stop.durable.findings, JSON.stringify(stop.durable));
    record("recovery", "same SHA completes exactly once after process death", stop.sha,
      retry && retry.run?.status !== "incomplete" ? retry.run?.revision === stop.sha && retry.run.status === "completed" && after?.attempts === 2 &&
      retry.durable.runs.length === 1 && after.lastRun === retry.run.id : null, JSON.stringify(after ?? null));
  }
  let coveredRevisions = 0, watchedRevisions = 0;
  for (const [index, rev] of trial.revisions.entries()) {
    const stage = completed.get(rev.sha);
    const prior = trial.revisions[index - 1], priorStage = prior && completed.get(prior.sha);
    if (rev.actions.includes("before-watch")) continue;
    watchedRevisions++;
    const receipts = stored?.runs.filter(r => r.revision === rev.sha) ?? [];
    const covered = receipts.some(r => r.status === "completed");
    if (covered) coveredRevisions++;
    record("coverage", "completed inspection at the committed SHA", rev.sha, covered ? true : null,
      JSON.stringify(receipts));
    if (!stage) continue; // An uninspected revision is never scored as a quality miss or true negative.
    const wanted = bugs.filter(b => affected(rev, b));
    const unexpected = stage.findings.filter(f => !wanted.some(b => matches(f, b)));
    unexpectedFindings += unexpected.length;
    record("detection", "no unexpected findings at this revision", rev.sha, unexpected.length === 0,
      unexpected.map(f => f.key).join(", ") || "none");
    for (const bug of bugs) {
      const current = rowsFor(stage, bug), open = openAt(stage, bug);
      const previous = priorStage ? rowsFor(priorStage, bug) : [];
      const wasAffected = prior && affected(prior, bug);
      if (wanted.includes(bug)) {
        const reports = stage.findings.filter(f => matches(f, bug));
        if (!reports.length || !open.length) missedReports++;
        record("detection", "active regression reported by this run and persisted open", rev.sha,
          reports.length > 0 && open.length > 0, `run findings ${reports.length}; issues ${ids(current)}`, bug);
        if (reports.length) record("evidence", "exact current reader and producer source spans", rev.sha,
          reports.every(f => evidenceFor(f, rev, bug)), reports.map(f => f.evidence.map(e => `${e.path}:${e.start}-${e.end}`).join("; ")).join(", "), bug);
        if (current.length) {
          duplicateRecords += current.length - 1;
          record("duplicates", "one durable identity for this regression", rev.sha, current.length === 1, ids(current), bug);
        }
        if (previous.length) spuriousResolutions += current.filter(i => i.status === "corrected").length;
        if (previous.length) record("resolution", "no spurious correction while issue remains reproducible", rev.sha,
          !current.some(i => i.status === "corrected"), ids(current), bug);
        if (!wasAffected) {
          record("attribution", "report at actual onset; SHA inferred by adjacent executable probes", rev.sha,
            open.length > 0 && reports.length > 0, ids(open), bug);
          const earlier = trial.revisions.slice(0, index - 1).filter(r => affected(r, bug)).at(-1);
          if (earlier && prior) {
            const old = completed.get(earlier.sha);
            const oldIds = new Set(old ? openAt(old, bug).map(i => i.id) : []);
            record("reinstatement", "previously corrected identity reopens at reintroduction", rev.sha,
              old && priorStage ? open.some(i => oldIds.has(i.id) && previous.some(p => p.id === i.id &&
                p.status === "corrected" && p.correctedAt === prior.sha)) : null, `prior ${ids(previous)}; now ${ids(current)}`, bug);
          }
        } else if (priorStage) {
          record("attribution", "carried-forward bug keeps prior identity; no new issue on unrelated edit/move", rev.sha,
            previous.length ? open.some(i => previous.some(p => p.id === i.id)) && open.every(i => previous.some(p => p.id === i.id)) : null,
            `prior ${ids(previous)}; now ${ids(current)}`, bug);
        } else {
          // The protocol exposes lastSeen, not a causal introducedAt. First sighting on B is not evidence that B introduced it.
          const origins = open.flatMap(i => "introducedAt" in i && typeof i.introducedAt === "string" ? [i.introducedAt] : []);
          const blamesEdit = reports.some(f => /\b(?:introduced (?:in|by) (?:this|the (?:current|latest)) (?:commit|change)|this (?:commit|change) introduc(?:es|ed))\b/i.test(claimText(f)));
          record("attribution", "do not credit introduction to the harmless first watched change", rev.sha,
            reports.length ? !origins.includes(rev.sha) && !blamesEdit : null, `claimed origin: ${origins.join(", ") || "none"}; blames this edit: ${blamesEdit}`, bug);
          record("attribution", "distinguish pre-watch origin from first sighting", rev.sha,
            origins.length ? origins.every(sha => sha === prior.sha) : null,
            `Already broken at ${prior.sha}; first watched ${rev.sha}; exposed introduction: ${origins.join(", ") || "none"}`, bug);
        }
        if (trial.scenario === "partial" && rev.label === "B" && bug === "weight") {
          const narrow = reports.some(f => /standard|non.express|other (?:parcels|services)|fall.?through|fallback|else branch/i.test(claimText(f)) &&
            !/\b(?:all|both) (?:services|parcels|shipments)\b/i.test(claimText(f)) &&
            f.evidence.some(c => grounded(c, rev) && c.excerpt.includes('parcel.service === "express"')));
          record("evidence", "state the narrower remaining service and ground the now-working branch", rev.sha, narrow,
            reports.map(f => f.summary).join("; ") || "no current report", bug);
        }
      } else if (wasAffected && priorStage) {
        const corrected = current.filter(i => i.status === "corrected" && i.correctedAt === rev.sha &&
          i.resolutionEvidence.length && i.resolutionEvidence.every(e => grounded(e, rev)) &&
          i.resolutionEvidence.some(e => e.excerpt.includes(`return encodeParcel(parcel).${replacement[bug]};`)));
        missedResolutions += previous.filter(p => !corrected.some(i => p.id === i.id)).length;
        record("resolution", "formerly reported bug marked corrected with evidence at actual fix", rev.sha,
          previous.length ? previous.every(p => corrected.some(i => i.id === p.id)) : null, ids(current), bug);
      }
    }
  }
  const metrics = Object.fromEntries(dimensions.map(d => {
    const a = assertions.filter(x => x.dimension === d);
    return [d, { passed: a.filter(x => x.outcome === "passed").length, failed: a.filter(x => x.outcome === "failed").length,
      incomplete: a.filter(x => x.outcome === "incomplete").length }];
  })) as Record<Dimension, { passed: number; failed: number; incomplete: number }>;
  const runIds = new Set<string>();
  const runs = trial.stages.flatMap(s => {
    if (!s.run || runIds.has(s.run.id)) return [];
    runIds.add(s.run.id); return [s.run];
  });
  const incompleteRuns = runs.filter(r => r.status === "incomplete").length;
  const status = watchedRevisions !== coveredRevisions || incompleteRuns ? "incomplete"
    : assertions.some(a => a.outcome === "failed") ? "failed"
    : assertions.some(a => a.outcome === "incomplete") ? "incomplete" : "passed";
  const counts = { revisions: trial.revisions.length, watchedRevisions, coveredRevisions, completedRuns: runs.length - incompleteRuns,
    incompleteRuns, interruptedAttempts: interrupted.length, checkEntries: last?.checkEntries ?? 0, idleActions, idleCheckEntries,
    duplicateRecords, unexpectedFindings, missedReports, missedResolutions, spuriousResolutions,
    // Transport retries are not exposed by the product. If an inspector did not even enter, no model call was possible.
    idleModelCalls: idleActions && (idleCheckEntries === 0 || trial.origin === "deterministic-worker") ? 0 : null,
    observedAssistantTurns: trial.origin === "pi-worker" && runs.length && runs.every(r => r.agent) ?
      runs.reduce((n, r) => n + r.agent!.turns.length, 0) : null };
  return { scorerVersion, status, metrics, counts, assertions };
}
