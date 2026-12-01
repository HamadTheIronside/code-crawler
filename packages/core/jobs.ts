import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Check, CheckRun, Inspection } from "../plugin-api/index.ts";
import { snapshot } from "../git/snapshot.ts";
import { reportJson } from "./redact.ts";

export async function inspect(db: DatabaseSync, repo: string, directory: string, revision: string,
                              check: string, implementation?: Check, onSaved?: (record: CheckRun) => void, retryOf?: string) {
  let inspection: Inspection;
  try {
    if (!implementation) throw new Error("Check unavailable");
    if (implementation.apiVersion !== 1) throw new Error("Incompatible check API");
    inspection = await implementation.inspect(snapshot(directory, revision), { repo, retryOf });
  } catch (e) {
    const reason = !implementation ? "Check unavailable" : implementation.apiVersion !== 1 ?
      "Incompatible check API" : "Failed to read the revision or execute the check";
    inspection = { status: "incomplete", findings: [], examined: [], diagnostics: [reason] };
  }
  const { findings, ...details } = inspection;
  const record: CheckRun = { id: randomUUID(), repo, revision, check, checkVersion: implementation?.version ?? "unavailable", ...details };
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("INSERT INTO runs VALUES (?,?,?)").run(record.id, repo, reportJson(record));
    const insert = db.prepare("INSERT INTO findings VALUES (?,?,?)");
    for (const finding of findings) insert.run(record.id, finding.key, reportJson(finding));
    onSaved?.(record);
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  return record;
}
