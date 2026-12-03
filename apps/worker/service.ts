import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { getSettings, openStore, updateSettings } from "../../packages/core/store.ts";
import { usageReader, validUsageDate } from "../../packages/core/usage.ts";
import { resolve, dirname } from "node:path";
import { git } from "../../packages/git/snapshot.ts";
import { readSource, readSourceDiff, SourceError } from "../../packages/git/source.ts";
import { Monitor } from "../../packages/core/monitor.ts";
import { readMemory } from "../../packages/memory/store.ts";
import { sourceChecks } from "../../packages/checks/index.ts";
import { ratchetCheck } from "../../packages/checks/ratchet/index.ts";
import type { Check, Finding } from "../../packages/plugin-api/index.ts";
import { editTag, listIssues } from "../../packages/core/issues.ts";
import { scanChanges } from "../../packages/core/scan-changes.ts";
import { findingMarkdown } from "../../packages/core/finding-markdown.ts";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { serveWeb } from "./web.ts";
import { skillRequest } from "./skills.ts";

class RequestError extends Error {
  status: number;
  constructor(status: number, detail: string) { super(detail); this.status = status; }
}

export async function startWorker(database: string, port = 0, checks?: readonly Check[], allowRegistry = true) {
  const configured = checks ?? [...sourceChecks, await ratchetCheck(), await (await import("../../packages/agent/inspect.ts")).piCheck(dirname(database))];
  const reserved = new Set([...configured.map(c => c.id), "pi-review", "package-releases", "repo-config", "operator-config"]);
  const db = openStore(database);
  const usage = usageReader(db, dirname(database));
  const monitor = new Monitor(db, dirname(database), configured, allowRegistry);
  const instance = randomUUID();
  const closing = new AbortController();
  const requireOpen = () => {
    if (closing.signal.aborted) throw new RequestError(503, "Worker is stopping");
  };
  async function body(req: IncomingMessage) {
    if (req.headers["content-type"]?.split(";")[0] !== "application/json") throw new RequestError(415, "Expected application/json");
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requireOpen();
    try {
      const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString());
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch { /* Return a single validation error for invalid bodies. */ }
    throw new RequestError(400, "Expected a JSON object");
  }
  const cursor = () => `${instance}:${db.prepare("SELECT total_changes() AS n").get()!.n}`;
  const requests = new Set<Promise<void>>();
  const server = createServer((req, res) => {
    // A disconnected socket can close before its handler finishes using the store.
    const request = handle(req, res).finally(() => requests.delete(request));
    requests.add(request);
  });
  async function handle(req: IncomingMessage, res: ServerResponse) {
    const send = (status: number, value: unknown) => {
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" });
      res.end(JSON.stringify(value));
    };
    try {
      requireOpen();
      const host = `127.0.0.1:${(server.address() as { port: number }).port}`;
      if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== `http://${host}`) ||
          req.headers["sec-fetch-site"] === "cross-site") throw new RequestError(403, "Local clients only");
      const url = new URL(req.url!, `http://${host}`);
      if (/^\/v1\/(?:skills|skill-checks|skill-validation)(?:\/|$)/.test(url.pathname)) {
        try { return send(200, await skillRequest(db, dirname(database), monitor, reserved, url, req.method!, () => body(req), closing.signal)); }
        catch (e) { throw e instanceof RequestError ? e : new RequestError(400, (e as Error).message); }
      }
      if (req.method === "GET" && !url.pathname.startsWith("/v1/") && await serveWeb(url.pathname, res)) return;
      if (req.method === "GET" && url.pathname === "/v1/usage") {
        const query = url.searchParams;
        const repo = query.get("repo"), from = query.get("from"), to = query.get("to");
        if (!repo || [...query.keys()].some(k => !["repo", "from", "to"].includes(k) || query.getAll(k).length !== 1))
          throw new RequestError(400, "Expected repo and optional from and to dates");
        if (!validUsageDate(from) || !validUsageDate(to) || (from && to && from > to))
          throw new RequestError(400, "Use inclusive UTC dates (YYYY-MM-DD) with from on or before to");
        if (!db.prepare("SELECT id FROM repositories WHERE id=?").get(repo)) throw new RequestError(404, "Unknown repository");
        return send(200, usage(repo, from, to));
      }
      if (req.method === "GET" && url.pathname === "/v1/status") return send(200, { protocolVersion: 1,
        piModel: configured.find(c => c.id === "pi-review")?.model ?? null });
      if (req.method === "GET" && url.pathname === "/v1/changes") {
        const since = url.searchParams.get("since"), disconnected = new AbortController();
        const signal = AbortSignal.any([closing.signal, disconnected.signal, AbortSignal.timeout(20000)]);
        res.once("close", () => disconnected.abort());
        while (!signal.aborted && since === cursor()) await delay(250, undefined, { signal }).catch(() => {});
        if (!res.destroyed) return send(200, { cursor: cursor() });
        return;
      }
      if (req.method === "GET" && url.pathname === "/v1/selection") return send(200,
        { repo: db.prepare("SELECT repo FROM selection WHERE slot=1").get()?.repo ?? null });
      if (req.method === "POST" && url.pathname === "/v1/selection") {
        const { repo, ...extra } = await body(req);
        if (typeof repo !== "string" || Object.keys(extra).length) throw new RequestError(400, "Expected repo");
        if (!db.prepare("SELECT id FROM repositories WHERE id=?").get(repo)) throw new RequestError(404, "Unknown repository");
        db.prepare("INSERT OR REPLACE INTO selection VALUES (1,?)").run(repo);
        return send(200, { id: repo });
      }
      if (req.method === "GET" && url.pathname === "/v1/scan-changes") {
        const repo = url.searchParams.get("repo");
        if (!repo || url.searchParams.size !== 1) throw new RequestError(400, "Expected repo");
        const report = scanChanges(db, repo);
        if (!report) throw new RequestError(404, "Unknown repository");
        return send(200, report);
      }
      if (req.method === "GET" && url.pathname === "/v1/finding-markdown") {
        const repo = url.searchParams.get("repo"), id = url.searchParams.get("issue");
        if (!repo || !id) throw new RequestError(400, "Expected repo and issue");
        const [issue] = listIssues(db, repo, null, null, id);
        if (!issue) throw new RequestError(404, "Unknown repository finding");
        const watch = db.prepare("SELECT source FROM watches WHERE repo=?").get(repo)!;
        const text = findingMarkdown(issue, String(watch.source));
        res.writeHead(200, { "content-type": "text/markdown; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
        res.end(text); return;
      }
      if (req.method === "GET" && url.pathname === "/v1/issues") {
        const repo = url.searchParams.get("repo");
        if (!repo) throw new RequestError(400, "Expected repo");
        if (!db.prepare("SELECT id FROM repositories WHERE id=?").get(repo)) throw new RequestError(404, "Unknown repository");
        return send(200, listIssues(db, repo, url.searchParams.get("tag"), url.searchParams.get("search")));
      }
      if (req.method === "POST" && url.pathname === "/v1/tags") {
        const { repo, issue, action, tag, replacement, ...other } = await body(req);
        if (typeof repo !== "string" || typeof issue !== "string" || typeof tag !== "string" || !tag.trim() ||
          typeof action !== "string" || !["add","remove","rename"].includes(action) || Object.keys(other).length ||
          (action === "rename" ? typeof replacement !== "string" || !replacement.trim() : replacement !== undefined))
          throw new RequestError(400, "Expected repo, issue, tag and action; rename requires a replacement");
        if (!editTag(db, repo, issue, action, tag.trim(), typeof replacement === "string" ? replacement.trim() : undefined))
          throw new RequestError(404, "Unknown repository finding");
        return send(200, { id: issue });
      }
      if (req.method === "GET" && ["/v1/source", "/v1/source-diff"].includes(url.pathname)) {
        const repo = url.searchParams.get("repo"), revision = url.searchParams.get("revision"), path = url.searchParams.get("path");
        if (!repo || !revision || !path) throw new RequestError(400, "Expected repo, revision and path");
        const dir = db.prepare(`SELECT directory FROM repositories JOIN memory ON id=repo WHERE repo=? AND revision=?`).get(repo, revision);
        if (!dir) throw new RequestError(404, "Source unavailable at recorded revision");
        const maxBytes = url.searchParams.has("maxBytes") ? Number(url.searchParams.get("maxBytes")) : undefined;
        if (maxBytes !== undefined && (!Number.isSafeInteger(maxBytes) || maxBytes < 1))
          throw new RequestError(400, "Expected maxBytes to be a positive integer");
        try {
          return send(200, url.pathname === "/v1/source-diff" ? await readSourceDiff(String(dir.directory), revision, path)
            : await readSource(String(dir.directory), revision, path, maxBytes));
        } catch (e) {
          if (e instanceof SourceError) throw new RequestError(e.status, e.message);
          throw new RequestError(404, "Source unavailable at recorded revision");
        }
      }
      if (req.method === "GET" && url.pathname === "/v1/memory") {
        const repo = url.searchParams.get("repo");
        if (!repo) throw new RequestError(400, "Expected repo");
        const memory = readMemory(db, repo);
        if (!memory) throw new RequestError(404, "Unknown repository");
        return send(200, memory);
      }
      if (req.method === "GET" && url.pathname === "/v1/watches") return send(200, monitor.list());
      if (req.method === "POST" && url.pathname === "/v1/watches") {
        const input = await body(req);
        if (typeof input.source !== "string" || Object.keys(input).length !== 1) throw new RequestError(400, "Expected Git source");
        try { return send(200, { id: monitor.register(input.source) }); }
        catch { throw new RequestError(400, "Use a Git URL without credentials or an absolute local path"); }
      }
      if (req.method === "GET" && url.pathname === "/v1/settings") return send(200, getSettings(db));
      if (req.method === "PATCH" && url.pathname === "/v1/settings") {
        const changes = await body(req);
        const settings = getSettings(db);
        if (!Object.keys(changes).length || Object.entries(changes).some(([name, value]) =>
          !Object.hasOwn(settings, name) || typeof value !== "number" || !Number.isSafeInteger(value) || value < 1))
          throw new RequestError(400, "Supply one or more known polling intervals in positive whole seconds");
        const updated = updateSettings(db, changes);
        monitor.settingsChanged();
        return send(200, updated);
      }
      if (req.method === "POST" && url.pathname === "/v1/repositories") {
        const input = await body(req);
        const { directory } = input;
        if (Object.keys(input).length !== 1 || typeof directory !== "string" || !directory) throw new RequestError(400, "Expected directory");
        const location = resolve(directory);
        try { git(location, ["rev-parse", "--git-dir"]); } catch { throw new RequestError(400, "Cannot open Git repository"); }
        const id = monitor.register(location);
        await monitor.poll(id);
        return send(200, { id });
      }
      if (req.method === "POST" && url.pathname === "/v1/check-runs") {
        const input = await body(req);
        const { repo, check } = input;
        if (Object.keys(input).length !== 2 || typeof repo !== "string" || typeof check !== "string") throw new RequestError(400, "Expected repo and check");
        const directory = db.prepare("SELECT directory FROM repositories WHERE id=?").get(repo)?.directory;
        if (typeof directory !== "string") throw new RequestError(404, "Unknown repository");
        await monitor.readyForInspection(repo);
        let revision = "";
        try {
          const watched = db.prepare("SELECT head FROM watches WHERE repo=?").get(repo);
          revision = watched ? String(watched.head ?? "") : git(directory, ["rev-parse", "--verify", "HEAD^{commit}"]).trim();
        } catch { /* The incomplete run still has a durable record. */ }
        return send(201, { id: await monitor.runCheck(repo, directory, revision, check, true) });
      }
      if (req.method === "GET" && url.pathname.startsWith("/v1/check-runs/")) {
        const row = db.prepare("SELECT record FROM runs WHERE id=?").get(url.pathname.slice("/v1/check-runs/".length));
        if (!row) throw new RequestError(404, "Unknown run");
        return send(200, JSON.parse(String(row.record)));
      }
      if (req.method === "GET" && url.pathname === "/v1/findings") {
        const run = url.searchParams.get("run");
        if (!run) throw new RequestError(400, "Expected run");
        const rows = db.prepare("SELECT record FROM findings WHERE run=? ORDER BY key").all(run);
        const findings: Finding[] = rows.map(r => JSON.parse(String(r.record)));
        const tag = url.searchParams.get("tag");
        return send(200, tag === null ? findings : findings.filter(f => f.tags.includes(tag)));
      }
      throw new RequestError(404, "Unknown operation");
    } catch (e) { send(e instanceof RequestError ? e.status : 500, { error: e instanceof RequestError ? e.message : "Worker operation failed" }); }
  }
  try {
    await new Promise<void>((ok, fail) => server.once("error", fail).listen(port, "127.0.0.1", ok));
  } catch (e) { await monitor.close(); db.close(); throw e; }
  let stopping: Promise<void> | undefined;
  async function stop() {
    const drained = new Promise<Error | undefined>(resolve => server.close(resolve));
    closing.abort();
    await Promise.all([monitor.close(), Promise.allSettled(requests)]);
    const err = await drained;
    db.close();
    if (err) throw err;
  }
  return {
    url: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
    close: () => stopping ??= stop(),
  };
}
