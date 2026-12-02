import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { activation, definition, installedSource, object, validId } from "../../packages/checks/skills/definition.ts";
import { installedSkills, installSkill, skillSettings } from "../../packages/checks/skills/store.ts";
import { snapshot } from "../../packages/git/snapshot.ts";
import { reportableSource } from "../../packages/core/redact.ts";
import type { Monitor } from "../../packages/core/monitor.ts";

export async function skillRequest(db: DatabaseSync, state: string, monitor: Monitor, reserved: Set<string>, url: URL,
                                  method: string, body: () => Promise<Record<string, unknown>>, signal: AbortSignal) {
  if (url.pathname === "/v1/skills" && method === "GET") return installedSkills(db);
  if (url.pathname === "/v1/skills" && method === "POST") {
    const request = await body();
    const { id, source, ref, entry, previousPin, ...extra } = request;
    if ([id, source, ref, entry].some(v => typeof v !== "string" || !v) || Object.keys(extra).length ||
        (previousPin !== undefined && typeof previousPin !== "string")) throw new Error("Expected id, source, ref, entry and optional previousPin");
    const pin = await installSkill(db, state, { id: String(id), source: String(source), ref: String(ref), entry: String(entry), previousPin }, signal);
    if (previousPin !== pin.pin) await monitor.skillsChanged();
    return pin;
  }
  const route = /^\/v1\/(skill-checks|skill-validation)\/([^/]+)\/([^/]+)$/.exec(url.pathname);
  const repo = route?.[2] ?? url.searchParams.get("repo");
  if (!repo) throw new Error("Expected a repository ID");
  const watch = db.prepare("SELECT head,directory FROM watches JOIN repositories ON repo=id WHERE repo=?").get(repo);
  if (!watch) throw new Error("Unknown repository");
  const managed = skillSettings(db, repo);
  if (!route && url.pathname === "/v1/skill-checks" && method === "GET") return managed.checks;
  if (!route) throw new Error("Unknown skill operation");
  const [, resource, , id] = route;
  if (!validId(id) || reserved.has(id)) throw new Error("Invalid or reserved check ID");
  if (resource === "skill-checks" && method === "DELETE") {
    if (!db.prepare("DELETE FROM skill_checks WHERE repo=? AND checkId=?").run(repo, id).changes)
      throw new Error("No API-managed skill check with this ID");
    await monitor.skillsChanged(repo);
    return { id };
  }
  if (method !== (resource === "skill-checks" ? "PUT" : "POST")) throw new Error("Unknown skill operation");
  const config = activation(await body());
  if (!watch.head) throw new Error("Waiting for the first Git snapshot");
  const tree = snapshot(String(watch.directory), String(watch.head));
  const file = join(state, "checks.json");
  let local, committed;
  try {
    local = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
    committed = tree.files().includes(".code-crawler.json") ? JSON.parse(tree.read(".code-crawler.json")) : {};
    if (!object(local) || !object(committed)) throw new Error();
  } catch { throw new Error("Invalid operator or committed checks configuration"); }
  const perWatch = object(local.watches) ? local.watches[repo] : undefined;
  for (const checks of [local.checks, object(perWatch) ? perWatch.checks : undefined, committed.checks]) {
    if (object(checks) && Object.hasOwn(checks, id)) throw new Error("Check ID already declared in a configuration file");
  }
  const sources = new Map(Object.entries(object(local.skills) ? local.skills : {}));
  const skill = definition(id, config, tree, name => installedSource(name, sources, managed.sources));
  if (resource === "skill-validation") return { revision: tree.revision, digest: skill.receipt.digest,
    eligibleFiles: tree.files().filter(path => reportableSource(path) && skill.matches(path)).length };
  db.prepare(`INSERT INTO skill_checks VALUES (?,?,?) ON CONFLICT(repo,checkId) DO UPDATE SET config=excluded.config`)
    .run(repo, id, JSON.stringify(config));
  await monitor.skillsChanged(repo);
  return { id };
}
