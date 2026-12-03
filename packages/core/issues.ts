import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { CheckRun, Finding, Inspection } from "../plugin-api/index.ts";
import type { Issue } from "../protocol/client.ts";
import { reportJson } from "./redact.ts";

// Called in the same transaction as the immutable run and its observations.
export function recordIssues(db: DatabaseSync, run: CheckRun, findings: Finding[], corrections: Inspection["corrections"], onlyKey?: string) {
  const { repo, revision, check } = run;
  const watch = db.prepare("SELECT head FROM watches WHERE repo=?").get(repo);
  if (watch?.head !== revision) return;
  if (check !== "package-releases" && !db.prepare("SELECT 1 FROM active_checks WHERE repo=? AND checkId=? AND version=?")
    .get(repo, check, run.checkVersion)) return;
  const seen = new Set(findings.map(f => f.key));
  const save = db.prepare(`INSERT INTO issues(id,repo,checkId,key,lastRun,lastSeen,checked,status) VALUES (?,?,?,?,?,?,?,'open')
    ON CONFLICT(repo,checkId,key) DO UPDATE SET lastRun=excluded.lastRun,lastSeen=excluded.lastSeen,checked=excluded.checked,
    status='open',correctedAt=NULL,resolutionEvidence='[]'`);
  for (const f of findings) save.run(randomUUID(), repo, check, f.key, run.id, revision, revision);
  const resolved = db.prepare(`UPDATE issues SET status='corrected',checked=?,correctedAt=coalesce(correctedAt,?),resolutionEvidence=?
    WHERE repo=? AND checkId=? AND key=?`);
  for (const c of corrections ?? []) {
    if (run.status !== "completed" || seen.has(c.key) || !c.evidence.length || !c.evidence.every(e => e.revision === revision)) continue;
    resolved.run(revision, revision, reportJson(c.evidence), repo, check, c.key);
    seen.add(c.key);
  }
  const missing = db.prepare(`UPDATE issues SET status='needs recheck',checked=?,correctedAt=NULL,resolutionEvidence='[]'
    WHERE repo=? AND checkId=? AND key=?`);
  for (const row of db.prepare("SELECT key FROM issues WHERE repo=? AND checkId=? AND (? IS NULL OR key=?)")
    .all(repo, check, onlyKey ?? null, onlyKey ?? null)) {
    if (!seen.has(String(row.key))) missing.run(revision, repo, check, row.key);
  }
}

export function listIssues(db: DatabaseSync, repo: string, tag: string | null, search: string | null, id?: string): Issue[] {
  const rows = db.prepare(`SELECT i.id,i.repo,i.checkId AS 'check',i.lastRun,i.lastSeen,
    CASE WHEN i.checked=w.head AND (i.checkId='package-releases' OR a.checkId IS NOT NULL) THEN i.status ELSE 'needs recheck' END AS status,
    i.correctedAt,i.resolutionEvidence,f.record FROM issues i JOIN watches w ON i.repo=w.repo
    LEFT JOIN active_checks a ON a.repo=i.repo AND a.checkId=i.checkId
    JOIN findings f ON i.lastRun=f.run AND i.key=f.key WHERE i.repo=? ${id === undefined ? "" : "AND i.id=?"}
    ORDER BY i.rowid`).all(repo, ...(id === undefined ? [] : [id]));
  const edits = db.prepare("SELECT tag,present FROM tag_edits WHERE issue=? ORDER BY rowid");
  return rows.flatMap(r => {
    const finding: Finding = JSON.parse(String(r.record));
    const tags = new Set(finding.tags);
    for (const e of edits.all(r.id)) { if (e.present) tags.add(String(e.tag)); else tags.delete(String(e.tag)); }
    if (tag !== null && !tags.has(tag)) return [];
    if (search && ![finding.summary, finding.claim?.subject?.path, finding.claim?.subject?.symbol, ...tags].join(" ")
      .toLowerCase().includes(search.toLowerCase())) return [];
    return [{ id: String(r.id), repo, check: String(r.check), lastRun: String(r.lastRun), lastSeen: String(r.lastSeen),
      status: r.status as Issue["status"], correctedAt: r.correctedAt as string | null,
      resolutionEvidence: JSON.parse(String(r.resolutionEvidence)), finding: { ...finding, tags: [...tags] } }];
  });
}

export function restoreIssueState(db: DatabaseSync, repo: string, revision: string) {
  const cached = db.prepare(`SELECT lastRun AS run,NULL AS package FROM jobs JOIN active_checks USING(repo,checkId,version)
    WHERE repo=? AND revision=? AND jobs.status='completed'
    UNION ALL SELECT run,name AS package FROM packages WHERE repo=? AND revision=?`).all(repo, revision, repo, revision);
  for (const row of cached) {
    const stored = db.prepare("SELECT record FROM runs WHERE id=?").get(row.run);
    if (!stored) continue;
    const run: CheckRun = JSON.parse(String(stored.record));
    const findings = db.prepare("SELECT record FROM findings WHERE run=?").all(row.run).map(f => JSON.parse(String(f.record)));
    const corrected = db.prepare("SELECT record FROM run_corrections WHERE run=?").get(row.run);
    recordIssues(db, run, findings, corrected ? JSON.parse(String(corrected.record)) : [], row.package ? `package:${row.package}` : undefined);
  }
}

export function editTag(db: DatabaseSync, repo: string, issue: string, action: string, tag: string, replacement?: string) {
  if (!db.prepare("SELECT id FROM issues WHERE repo=? AND id=?").get(repo, issue)) return false;
  db.exec("BEGIN IMMEDIATE");
  try {
    const change = db.prepare("INSERT INTO tag_edits VALUES (?,?,?) ON CONFLICT(issue,tag) DO UPDATE SET present=excluded.present");
    change.run(issue, tag, action === "add" ? 1 : 0);
    if (action === "rename") change.run(issue, replacement!, 1);
    db.exec("COMMIT"); return true;
  } catch (e) { db.exec("ROLLBACK"); throw e; }
}
