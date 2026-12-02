import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Check, CheckRun, Finding, Inspection } from "../plugin-api/index.ts";
import { snapshot } from "../git/snapshot.ts";
import { redact, reportJson } from "./redact.ts";
import type { MemoryMap } from "../memory/graph.ts";
import { collectEvidence } from "../checks/tests/evidence.ts";
import { recordIssues } from "./issues.ts";
import { skillFactKey } from "../agent/skill-identity.ts";

function reportKey(key: string) {
  return redact(key) === key ? key : `redacted:${createHash("sha256").update(key).digest("hex")}`;
}

// An older issue may own the passage-only key (and user tags). Reuse it for
// the same recorded facts, never for a different issue that happens to cite it.
function retainSkillKeys(db: DatabaseSync, repo: string, check: string, findings: Finding[], passages: Map<string, string>) {
  const prior = db.prepare(`SELECT f.record FROM issues i JOIN findings f ON f.run=i.lastRun AND f.key=i.key
    WHERE i.repo=? AND i.checkId=? AND i.key=?`);
  for (const f of findings) {
    const passage = passages.get(f.key);
    if (passage === undefined) continue;
    const legacy = `${check}:${passage}`;
    const row = prior.get(repo, check, legacy);
    if (!row) continue;
    const previous: Finding = JSON.parse(String(row.record));
    if (skillFactKey(check, passage, previous.claim) === f.key) f.key = legacy;
    else if (f.key === legacy) f.key = skillFactKey(check, passage, f.claim, true);
  }
}

export async function inspect(db: DatabaseSync, repo: string, directory: string, revision: string,
                              check: string, implementation?: Check, onSaved?: (record: CheckRun) => void, retryOf?: string, localOnly = false,
                              onlyKey?: string) {
  let inspection: Inspection;
  const startedAt = Date.now();
  const start = performance.now();
  try {
    if (!implementation) throw new Error("Check unavailable");
    if (implementation.apiVersion !== 1) throw new Error("Incompatible check API");
    const relationships = () => {
      const row = db.prepare("SELECT payload FROM memory WHERE repo=? AND revision=? AND status='completed'").get(repo, revision);
      return row ? JSON.parse(String(row.payload)).edges : [];
    };
    inspection = await implementation.inspect(snapshot(directory, revision), { repo, retryOf, relationships });
  } catch (e) {
    const reason = !implementation ? "Check unavailable" : implementation.apiVersion !== 1 ?
      "Incompatible check API" : "Failed to read the revision or execute the check";
    inspection = { status: "incomplete", findings: [], examined: [], diagnostics: [reason],
      ...(implementation?.apiVersion === 1 ? { executionFailed: true } : {}) };
  }
  const { findings, skillPassages, interpretations, tests, corrections, ...details } = inspection;
  const elapsedMs = performance.now() - start;
  if (details.agent) details.agent.elapsedMs = elapsedMs;
  for (const test of tests ?? []) {
    const finding = findings.find(f => f.key === test.key);
    if (finding) finding.testEvidence = await collectEvidence(directory, revision, test, localOnly);
  }
  const record: CheckRun = { id: randomUUID(), repo, revision, check, checkVersion: implementation?.version ?? "unavailable",
    ...details, ...(implementation?.skill ? { skill: implementation.skill } : {}), startedAt, elapsedMs };
  const savedFindings = findings.map(f => ({ ...f, key: reportKey(f.key) }));
  const savedCorrections = corrections?.map(c => ({ ...c, key: reportKey(c.key) }));
  db.exec("BEGIN IMMEDIATE");
  try {
    if ((check === "pi-review" || implementation?.runtime === "pi") && record.agent?.attemptKey) {
      const prior = db.prepare(`SELECT record FROM runs WHERE repo=? AND json_extract(record,'$.check')=? AND json_extract(record,'$.agent.attemptKey')=?`)
        .get(repo, check, record.agent.attemptKey);
      if (prior) {
        const saved: CheckRun = JSON.parse(String(prior.record));
        onSaved?.(saved);
        db.exec("COMMIT");
        return saved;
      }
    }
    db.prepare("INSERT INTO runs VALUES (?,?,?)").run(record.id, repo, reportJson(record));
    if (savedCorrections?.length) db.prepare("INSERT INTO run_corrections VALUES (?,?)").run(record.id, reportJson(savedCorrections));
    if (implementation?.skill && skillPassages) retainSkillKeys(db, repo, check, savedFindings, skillPassages);
    const insert = db.prepare("INSERT INTO findings VALUES (?,?,?)");
    for (const finding of savedFindings) insert.run(record.id, finding.key, reportJson(finding));
    recordIssues(db, record, savedFindings, savedCorrections, onlyKey);
    if (interpretations?.length && check === "pi-review" && record.status === "completed") {
      const row = db.prepare("SELECT payload FROM memory WHERE repo=? AND revision=?").get(repo, revision);
      if (row) {
        const map: MemoryMap = JSON.parse(String(row.payload));
        for (const interpretation of interpretations) {
          const feature = map.nodes.find(n => n.id === interpretation.feature);
          if (!feature || !interpretation.evidence.some(e => e.path === feature.path && e.start <= feature.evidence.end &&
            e.end >= feature.evidence.start)) continue;
          map.explanations = map.explanations.filter(e => e.feature !== feature.id || e.basis !== "pi");
          map.explanations.push(interpretation);
        }
        db.prepare("UPDATE memory SET payload=? WHERE repo=? AND revision=?").run(reportJson(map), repo, revision);
      }
    }
    onSaved?.(record);
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  return record;
}
