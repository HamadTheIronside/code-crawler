import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Check, CheckRun, Inspection } from "../plugin-api/index.ts";
import { snapshot } from "../git/snapshot.ts";
import { reportJson } from "./redact.ts";
import type { MemoryMap } from "../memory/graph.ts";
import { collectEvidence } from "../checks/tests/evidence.ts";
import { recordIssues } from "./issues.ts";

export async function inspect(db: DatabaseSync, repo: string, directory: string, revision: string,
                              check: string, implementation?: Check, onSaved?: (record: CheckRun) => void, retryOf?: string, localOnly = false,
                              onlyKey?: string) {
  let inspection: Inspection;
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
    inspection = { status: "incomplete", findings: [], examined: [], diagnostics: [reason] };
  }
  const { findings, interpretations, tests, corrections, ...details } = inspection;
  for (const test of tests ?? []) {
    const finding = findings.find(f => f.key === test.key);
    if (finding) finding.testEvidence = await collectEvidence(directory, revision, test, localOnly);
  }
  const record: CheckRun = { id: randomUUID(), repo, revision, check, checkVersion: implementation?.version ?? "unavailable", ...details };
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("INSERT INTO runs VALUES (?,?,?)").run(record.id, repo, reportJson(record));
    if (corrections?.length) db.prepare("INSERT INTO run_corrections VALUES (?,?)").run(record.id, reportJson(corrections));
    const insert = db.prepare("INSERT INTO findings VALUES (?,?,?)");
    for (const finding of findings) insert.run(record.id, finding.key, reportJson(finding));
    recordIssues(db, record, findings, corrections, onlyKey);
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
