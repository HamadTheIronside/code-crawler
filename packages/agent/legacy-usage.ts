import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Usage } from "@earendil-works/pi-ai";
import type { AgentTurn, CheckRun } from "../protocol/client.ts";
import { attemptKey, turnMeters } from "./usage.ts";

type Receipt = Pick<CheckRun, "repo" | "revision" | "checkVersion" | "agent">;

// Old receipts have turn totals, but no start date or component counters.
// The worker's own durable Pi store can supply them only if the keyed input
// and its complete ordered trace agree. Never open a harness, scan for files,
// load message text, or use a filesystem timestamp as evidence of a run.
export function legacyUsage(state: string, run: Receipt, previous?: string) {
  const key = attemptKey(run.repo, run.revision, run.checkVersion, previous);
  if (!run.agent?.turns.length) return;
  let ledger: DatabaseSync | undefined;
  try {
    ledger = new DatabaseSync(join(state, "investigations", key + ".sqlite"), { readOnly: true });
    ledger.exec("BEGIN");
    // Pinned pi-durable v1.7 SQLite schema. A different schema cannot
    // invalidate a saved worker receipt; it simply supplies no extra fields.
    if (ledger.prepare("SELECT version FROM durable_schema").get()?.version !== 2) return;
    const submission = ledger.prepare(`SELECT s.conversation_id, json_extract(e.record,'$.model[0].timestamp') AS startedAt
      FROM submissions s JOIN entries e ON e.id=json_extract(s.record,'$.entry') AND e.conversation_id=s.conversation_id
      WHERE json_extract(s.record,'$.requestId')=? AND s.status IN ('done','unanswered')
      AND json_extract(e.record,'$.kind')='pi.user'`).get(key);
    if (typeof submission?.startedAt !== "number" || !Number.isFinite(new Date(submission.startedAt).getTime())) return;
    const rows = ledger.prepare(`SELECT json_extract(record,'$.model[0].api') AS api,
      json_extract(record,'$.model[0].usage') AS usage, json_extract(record,'$.model[0].provider') AS provider,
      json_extract(record,'$.model[0].model') AS model, json_extract(record,'$.model[0].responseModel') AS responseModel,
      json_extract(record,'$.model[0].thinkingLevel') AS requestedEffort,
      json_extract(record,'$.model[0].providerThinkingLevel') AS effort
      FROM entries WHERE conversation_id=? AND json_extract(record,'$.kind')='pi.assistant' ORDER BY id`).all(submission.conversation_id);
    if (rows.length !== run.agent.turns.length) return;
    const turns: AgentTurn[] = [];
    for (const [i, row] of rows.entries()) {
      const saved = run.agent.turns[i];
      const meters = turnMeters(String(row.api), JSON.parse(String(row.usage)) as Usage);
      if (saved.tokens !== meters.tokens || saved.model !== row.model || saved.provider !== row.provider ||
          saved.effort !== row.effort || saved.responseModel !== row.responseModel || saved.requestedEffort !== row.requestedEffort)
        return;
      turns.push({ ...meters, ...saved });
    }
    return { startedAt: submission.startedAt, turns };
  } catch {
    // Missing, unreadable or incompatible historical ledger: retain receipt facts.
    return;
  } finally { ledger?.close(); }
}
