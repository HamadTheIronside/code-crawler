import type { DatabaseSync } from "node:sqlite";
import { Worker } from "node:worker_threads";
import { git } from "../git/snapshot.ts";
import { reportJson } from "../core/redact.ts";
import type { MemoryMap } from "./graph.ts";

const indexVersion = "1";
const empty = (): MemoryMap => ({ nodes: [], edges: [], explanations: [], gaps: [] });
export function readMemory(db: DatabaseSync, repo: string) {
  const row = db.prepare(`SELECT head,status,payload,transitions FROM watches LEFT JOIN memory ON watches.repo=memory.repo
    AND head=memory.revision WHERE watches.repo=?`).get(repo);
  return row && { revision: row.head, status: row.status ?? "pending",
    ...(row.payload ? JSON.parse(String(row.payload)) : empty()), transitions: JSON.parse(String(row.transitions ?? "[]")) };
}

export function prepareMemory(db: DatabaseSync, repo: string, directory: string, revision: string, previous: string | null) {
  const existing = db.prepare("SELECT version,status FROM memory WHERE repo=? AND revision=?").get(repo, revision);
  if (existing?.version === indexVersion && existing.status === "completed") return false;
  if (existing?.status === "pending") return true;
  const old = previous && db.prepare("SELECT payload FROM memory WHERE repo=? AND revision=?").get(repo, previous);
  const map: MemoryMap = old ? JSON.parse(String(old.payload)) : empty();
  const changed = new Set(previous ? git(directory, ["diff", "--name-only", "--no-renames", "-z", previous, revision]).split("\0") : []);
  const affected = new Set(map.nodes.filter(n => changed.has(n.path)).map(n => n.id));
  let size: number;
  do {
    size = affected.size;
    for (const edge of map.edges) if (affected.has(edge.to)) affected.add(edge.from);
  } while (affected.size !== size);
  const stale = map.explanations.filter(e => affected.has(e.feature) || e.evidence.some(c => changed.has(c.path)));
  for (const entry of stale) entry.status = "Needs recheck";
  const transitions = stale.length ? [{ status: "Needs recheck", features: [...new Set(stale.map(e => e.feature))] }] : [];
  db.prepare("INSERT OR REPLACE INTO memory VALUES (?,?,?,'pending',?,?)")
    .run(repo, revision, indexVersion, reportJson(map), JSON.stringify(transitions));
  return true;
}

export async function finishMemory(db: DatabaseSync, repo: string, directory: string, revision: string) {
  // Keep the API, Git polling and other repositories responsive while resolving symbols.
  const module = import.meta.url.endsWith(".ts") ? "./index-worker.ts" : "./index-worker.js";
  try {
    const map = await new Promise<MemoryMap>((ok, fail) => {
      const worker = new Worker(new URL(module, import.meta.url), { execArgv: [], workerData: { directory, revision } });
      worker.once("message", ok).once("error", fail).once("exit", () => fail(new Error("Index worker exited without a map")));
    });
    const staged = db.prepare("SELECT payload FROM memory WHERE repo=? AND revision=?").get(repo, revision);
    if (staged) {
      const previous: MemoryMap = JSON.parse(String(staged.payload));
      map.explanations.push(...previous.explanations.filter(e => e.basis === "pi"));
    }
    db.prepare("UPDATE memory SET status='completed',payload=? WHERE repo=? AND revision=?").run(reportJson(map), repo, revision);
  } catch {
    const staged = db.prepare("SELECT payload FROM memory WHERE repo=? AND revision=?").get(repo, revision);
    const map: MemoryMap = staged ? JSON.parse(String(staged.payload)) : empty();
    map.gaps.push({ path: "", detail: "Index worker could not read or resolve the committed TypeScript sources" });
    db.prepare("UPDATE memory SET status='incomplete',payload=? WHERE repo=? AND revision=?").run(reportJson(map), repo, revision);
  }
}
