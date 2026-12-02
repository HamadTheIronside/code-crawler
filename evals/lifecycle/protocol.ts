import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { request } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { CheckRun, Issue, Finding, ListWatches200Item } from "../../packages/protocol/client.ts";
import type { Action } from "./fixture.ts";
import type { Durable, Job, Revision, Stage, WorkerOptions } from "./types.ts";

export async function spawnWorker(options: WorkerOptions) {
  const child = fork(new URL("./child.ts", import.meta.url), [JSON.stringify(options)], { execArgv: [], silent: false });
  const ready = Promise.withResolvers<string>();
  const interrupted = Promise.withResolvers<void>();
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((ok, fail) => {
    child.once("error", fail);
    child.once("exit", (code, signal) => ok({ code, signal }));
  });
  const died = exited.then(({ code, signal }) => { throw new Error(`Worker exited: ${signal ?? code}`); });
  child.on("message", (m: { event: string; url?: string }) => {
    if (m.event === "ready") ready.resolve(m.url!);
    if (m.event === "interrupt") interrupted.resolve();
  });
  const url = await Promise.race([ready.promise, died]);
  // Node's native HTTP client has no implicit body/header deadline for a long model investigation.
  const exchange = (route: string, method = "GET", data?: unknown) =>
    new Promise<{ status: number; body: any }>((ok, fail) => {
      const req = request(`${url}/v1/${route}`, { method, headers: data ? { "content-type": "application/json" } : {} }, res => {
        const parts: Buffer[] = [];
        res.on("data", p => parts.push(p));
        res.on("error", fail);
        res.on("end", () => {
          try { ok({ status: res.statusCode!, body: JSON.parse(Buffer.concat(parts).toString()) }); } catch (e) { fail(e); }
        });
      });
      req.on("error", fail);
      req.end(data === undefined ? undefined : JSON.stringify(data));
    });
  const api = async <T>(route: string, method?: string, data?: unknown): Promise<T> => {
    const r = await exchange(route, method, data);
    assert.ok(r.status < 300, `Worker ${method ?? "GET"} ${route}: ${r.status}`);
    return r.body;
  };
  return {
    api, exchange, interrupt: () => Promise.race([interrupted.promise, died]),
    async stop(kill = false) {
      if (child.exitCode === null && child.signalCode === null) {
        if (kill) child.kill("SIGKILL"); else child.send("close");
      }
      const { code, signal } = await exited;
      if (kill) assert.equal(signal, "SIGKILL"); else assert.equal(code, 0);
    },
  };
}
export type WorkerProcess = Awaited<ReturnType<typeof spawnWorker>>;

function durableState(state: string): Durable {
  const db = new DatabaseSync(join(state, "worker.sqlite"), { readOnly: true });
  try {
    db.exec("BEGIN");
    const jobs = db.prepare("SELECT revision,status,lastRun,attempts FROM jobs ORDER BY rowid").all() as unknown as Job[];
    const runs = db.prepare("SELECT id,json_extract(record,'$.revision') AS revision,json_extract(record,'$.status') AS status FROM runs ORDER BY rowid")
      .all() as unknown as Durable["runs"];
    const count = (table: "issues" | "findings") => Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n);
    return { jobs, runs, issues: count("issues"), findings: count("findings") };
  } finally { db.close(); }
}
export async function observe(worker: WorkerProcess, state: string, rev: Revision, action: Action): Promise<Stage> {
  const [watch = null] = await worker.api<ListWatches200Item[]>("watches");
  const runId = watch?.current[0]?.lastRun;
  const run = runId ? await worker.api<CheckRun>(`check-runs/${runId}`) : null;
  const findings = runId ? await worker.api<Finding[]>(`findings?run=${runId}`) : [];
  const issues = watch ? await worker.api<Issue[]>(`issues?repo=${watch.repo}`) : [];
  if (run) {
    assert.ok(watch);
    assert.equal(run.id, runId);
    assert.equal(run.repo, watch.repo);
    assert.equal(run.revision, watch.head);
  }
  const journal = join(state, "inspections.jsonl");
  const checkEntries = existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n")
    .map(line => JSON.parse(line)).filter(e => e.event === "entry").length : 0;
  const sourceReceipts = [];
  if (watch?.head === rev.sha) {
    for (const path of ["reader.ts", "tariff.ts", "parcel.ts", "../probe.ts", "manifest.json"]) {
      const query = new URLSearchParams({ repo: watch.repo, revision: rev.sha, path });
      sourceReceipts.push({ path, ...await worker.exchange(`source?${query}`) });
    }
  }
  return { label: rev.label, sha: rev.sha, action, watch, run, findings, issues, checkEntries, sourceReceipts, durable: durableState(state) };
}
