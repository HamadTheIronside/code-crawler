import type { DatabaseSync } from "node:sqlite";
import type { CheckComparison, CheckRun, Citation, Finding, Issue, ScanChanges, ScanIssueChange, ScanReceipt } from "../protocol/client.ts";
import { listIssues } from "./issues.ts";

type Job = ScanReceipt & { queued: number };
function jobAt(db: DatabaseSync, repo: string, revision: string, check: string, version: string): Job {
  const job = db.prepare(`SELECT j.rowid AS queued,j.status,j.lastRun AS run,r.record FROM jobs j
    LEFT JOIN runs r ON r.id=j.lastRun AND r.repo=j.repo
    WHERE j.repo=? AND j.revision=? AND j.checkId=? AND j.version=?`).get(repo, revision, check, version);
  const missing = { queued: 0, status: "missing" as const, revision, run: null };
  if (!job) return missing;
  const run: CheckRun | null = job.record ? JSON.parse(String(job.record)) : null;
  if (run && (run.repo !== repo || run.revision !== revision || run.check !== check || run.checkVersion !== version || run.id !== job.run))
    return missing;
  if (job.status === "completed" && run?.status !== "completed") return missing;
  return { queued: Number(job.queued), revision, status: job.status as Job["status"], run: run?.id ?? null };
}
function receipt({ revision, status, run }: Job): ScanReceipt { return { revision, status, run }; }
function observations(db: DatabaseSync, run: string) {
  return new Map(db.prepare("SELECT key,record FROM findings WHERE run=?").all(run)
    .map(row => [String(row.key), JSON.parse(String(row.record)) as Finding]));
}
function changes(db: DatabaseSync, issues: Issue[], current: Job, previous: Job): ScanIssueChange[] {
  const latest = observations(db, current.run!), prior = observations(db, previous.run!);
  const row = db.prepare("SELECT record FROM run_corrections WHERE run=?").get(current.run!);
  const corrections = new Map<string, Citation[]>((row ? JSON.parse(String(row.record)) : [])
    .map((c: { key: string; evidence: Citation[] }) => [c.key, c.evidence]));
  const earlier = db.prepare(`SELECT 1 FROM findings f JOIN runs r ON r.id=f.run WHERE f.key=? AND r.repo=?
    AND json_extract(r.record,'$.check')=? AND json_extract(r.record,'$.revision')!=? LIMIT 1`);
  const items: ScanIssueChange[] = [];
  for (const issue of issues) {
    const key = issue.finding.key, now = latest.get(key), old = prior.get(key);
    let kind: ScanIssueChange["kind"];
    let after = now?.evidence ?? [];
    if (now && old) kind = "still-open";
    else if (now) {
      // Reusing a cached job after a rewind is itself evidence this finding was seen before.
      kind = current.queued < previous.queued || earlier.get(key, issue.repo, issue.check, current.revision) ? "seen-again" : "new";
    } else if (issue.status === "corrected" && issue.correctedAt === current.revision) {
      const evidence = corrections.get(key);
      if (!evidence?.length || !evidence.every(c => c.revision === current.revision && c.path && c.start >= 1 && c.end >= c.start) ||
        JSON.stringify(evidence) !== JSON.stringify(issue.resolutionEvidence)) continue;
      kind = "corrected"; after = evidence;
    } else if (issue.status === "needs recheck") kind = "unconfirmed";
    else continue;
    items.push({ issue: issue.id, kind, summary: issue.finding.summary, tags: issue.finding.tags,
      before: old?.evidence ?? (now ? [] : issue.finding.evidence), after });
  }
  return items;
}

export function scanChanges(db: DatabaseSync, repo: string): ScanChanges | null {
  const watch = db.prepare("SELECT head,previousHead FROM watches WHERE repo=?").get(repo);
  if (!watch) return null;
  const revision = watch.head as string | null;
  let previousRevision = watch.previousHead as string | null;
  let basis: ScanChanges["basis"] = previousRevision ? "watch" : "none";
  if (revision && !previousRevision) {
    // Older stores didn't retain head transitions. Never infer Git ancestry or claim a poll order for these.
    const older = db.prepare(`SELECT revision FROM jobs WHERE repo=? GROUP BY revision
      HAVING min(rowid)<(SELECT min(rowid) FROM jobs WHERE repo=? AND revision=?) ORDER BY min(rowid) DESC LIMIT 1`).get(repo, repo, revision);
    if (older) { previousRevision = String(older.revision); basis = "saved-order"; }
  }
  const checks: CheckComparison[] = [];
  if (revision) {
    const issues = listIssues(db, repo, null, null);
    for (const row of db.prepare("SELECT checkId,version FROM active_checks WHERE repo=? ORDER BY checkId").all(repo)) {
      const check = String(row.checkId), version = String(row.version);
      const now = jobAt(db, repo, revision, check, version);
      const prev = previousRevision ? jobAt(db, repo, previousRevision, check, version) : null;
      const status = now.status !== "completed" ? "partial" : !prev ? "first" : prev.status === "completed" ? "compared" : "partial";
      checks.push({ check, version, status, current: receipt(now), previous: prev ? receipt(prev) : null,
        items: status === "compared" ? changes(db, issues.filter(i => i.check === check), now, prev!) : [] });
    }
  }
  return { repo, revision, previousRevision, basis, checks };
}
