import { readFileSync } from "node:fs";
import { isDeepStrictEqual as equal } from "node:util";
import { score, type Label, type Observation } from "./score.ts";

export interface RecordV1 extends Observation {
  schemaVersion: 1;
  caseId: string;
  phase: string;
  label: Label;
  scorerVersion: string;
  build: string;
  toolVersions: Record<string, string>;
  model: string | null;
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

export function compare(before: RecordV1[], after: RecordV1[]) {
  const index = (rows: RecordV1[]) => {
    const result = new Map(rows.map(row => [row.caseId, row]));
    if (result.size !== rows.length) throw new Error("Expected one observation per case in each phase");
    return result;
  };
  const a = index(before), b = index(after);
  return [...new Set([...a.keys(), ...b.keys()])].sort().map(caseId => {
    const old = a.get(caseId), now = b.get(caseId);
    if (!old || !now || old.revision !== now.revision || !equal(old.label, now.label))
      return { caseId, status: "non-comparable", reason: "Missing case, changed revision or changed label" };
    const changed = ["build", "toolVersions", "model", "promptVersion", "scorerVersion"].filter(k =>
      !equal(old[k as keyof RecordV1], now[k as keyof RecordV1]));
    if (old.run.checkVersion !== now.run.checkVersion) changed.push("checkVersion");
    const previous = score(now.label, old), current = score(now.label, now);
    if (previous.incomplete || current.incomplete || old.contractTest.status !== 0 || now.contractTest.status !== 0)
      return { caseId, status: "incomplete", changed, before: old.run.status, after: now.run.status };
    const minus = (left: string[], right: string[]) => {
      const remaining = right.slice();
      return left.filter(id => {
        const i = remaining.indexOf(id);
        if (i < 0) return true;
        remaining.splice(i, 1); return false;
      });
    };
    return { caseId, status: "comparable", changed, lostHits: minus(previous.hits, current.hits),
      gainedHits: minus(current.hits, previous.hits), newFalseAlarms: minus(current.falseAlarms, previous.falseAlarms),
      removedFalseAlarms: minus(previous.falseAlarms, current.falseAlarms),
      before: previous, after: current };
  });
}
