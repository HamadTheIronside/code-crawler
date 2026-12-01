import { createServer, type IncomingMessage } from "node:http";
import { getSettings, openStore, updateSettings } from "../../packages/core/store.ts";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { git, snapshot } from "../../packages/git/snapshot.ts";
import { documentedCharge } from "../../packages/checks/documented-charge.ts";
import type { Check, CheckRun, Finding, Inspection } from "../../packages/plugin-api/index.ts";

class RequestError extends Error {
  status: number;
  constructor(status: number, detail: string) { super(detail); this.status = status; }
}

async function body(req: IncomingMessage) {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json") throw new RequestError(415, "Expected application/json");
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString());
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch { /* Return a single validation error for invalid bodies. */ }
  throw new RequestError(400, "Expected a JSON object");
}

export async function startWorker(database: string, port = 0, checks: readonly Check[] = [documentedCharge]) {
  const db = openStore(database);
  const server = createServer(async (req, res) => {
    const send = (status: number, value: unknown) => {
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" });
      res.end(JSON.stringify(value));
    };
    try {
      const host = `127.0.0.1:${(server.address() as { port: number }).port}`;
      if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== `http://${host}`) ||
          req.headers["sec-fetch-site"] === "cross-site") throw new RequestError(403, "Local clients only");
      const url = new URL(req.url!, `http://${host}`);
      if (req.method === "GET" && url.pathname === "/v1/status") return send(200, { protocolVersion: 1 });
      if (req.method === "GET" && url.pathname === "/v1/settings") return send(200, getSettings(db));
      if (req.method === "PATCH" && url.pathname === "/v1/settings") {
        const changes = await body(req);
        const settings = getSettings(db);
        if (!Object.keys(changes).length || Object.entries(changes).some(([name, value]) =>
          !Object.hasOwn(settings, name) || typeof value !== "number" || !Number.isSafeInteger(value) || value < 1))
          throw new RequestError(400, "Supply one or more known polling intervals in positive whole seconds");
        return send(200, updateSettings(db, changes));
      }
      if (req.method === "POST" && url.pathname === "/v1/repositories") {
        const input = await body(req);
        const { directory } = input;
        if (Object.keys(input).length !== 1 || typeof directory !== "string" || !directory) throw new RequestError(400, "Expected directory");
        const location = resolve(directory);
        try { git(location, ["rev-parse", "--git-dir"]); } catch { throw new RequestError(400, "Cannot open Git repository"); }
        db.prepare("INSERT OR IGNORE INTO repositories VALUES (?,?)").run(randomUUID(), location);
        return send(200, db.prepare("SELECT id FROM repositories WHERE directory=?").get(location));
      }
      if (req.method === "POST" && url.pathname === "/v1/check-runs") {
        const input = await body(req);
        const { repo, check } = input;
        if (Object.keys(input).length !== 2 || typeof repo !== "string" || typeof check !== "string") throw new RequestError(400, "Expected repo and check");
        const directory = db.prepare("SELECT directory FROM repositories WHERE id=?").get(repo)?.directory;
        if (typeof directory !== "string") throw new RequestError(404, "Unknown repository");
        const implementation = checks.find(c => c.id === check);
        let revision = "";
        let inspection: Inspection;
        try {
          revision = git(directory, ["rev-parse", "--verify", "HEAD^{commit}"]).trim();
          inspection = implementation ? await implementation.inspect(snapshot(directory, revision)) :
            { status: "incomplete", diagnostics: ["Check unavailable"], findings: [], examined: [] };
        } catch {
          inspection = { status: "incomplete", diagnostics: ["Failed to read the revision or execute the check"], findings: [], examined: [] };
        }
        const { findings, ...details } = inspection;
        const record: CheckRun = { id: randomUUID(), repo, revision, check, checkVersion: implementation?.version ?? "unavailable", ...details };
        db.exec("BEGIN");
        try {
          db.prepare("INSERT INTO runs VALUES (?,?,?)").run(record.id, repo, JSON.stringify(record));
          const insert = db.prepare("INSERT INTO findings VALUES (?,?,?)");
          for (const finding of findings) insert.run(record.id, finding.key, JSON.stringify(finding));
          db.exec("COMMIT");
        } catch (e) { db.exec("ROLLBACK"); throw e; }
        return send(201, { id: record.id });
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
  });
  try {
    await new Promise<void>((ok, fail) => server.once("error", fail).listen(port, "127.0.0.1", ok));
  } catch (e) { db.close(); throw e; }
  return {
    url: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
    close: () => new Promise<void>((ok, fail) => server.close(err => { db.close(); if (err) fail(err); else ok(); })),
  };
}
