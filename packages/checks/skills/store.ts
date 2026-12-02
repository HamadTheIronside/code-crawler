import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { gitRemote, sourceLocation } from "../../git/remote.ts";
import { snapshot } from "../../git/snapshot.ts";
import type { InstalledSkill, SkillInstall } from "../../protocol/client.ts";
import { entryPath, skillText, validId } from "./definition.ts";

export function installedSkills(db: DatabaseSync): InstalledSkill[] {
  return db.prepare("SELECT id,source,entry,pin,digest,licenseFiles FROM installed_skills JOIN skill_versions USING(id,pin) ORDER BY id")
    .all().map(row => ({ id: String(row.id), source: String(row.source), entry: String(row.entry),
      pin: String(row.pin), digest: String(row.digest), licenseFiles: JSON.parse(String(row.licenseFiles)),
      versions: db.prepare("SELECT pin FROM skill_versions WHERE id=? ORDER BY rowid DESC").all(row.id).map(v => String(v.pin)) }));
}

export async function installSkill(db: DatabaseSync, state: string, request: SkillInstall, signal: AbortSignal) {
  const { id, ref, entry } = request;
  if (!validId(id) || !/^[a-zA-Z0-9][\w./-]*$/.test(ref) || ref.includes(".."))
    throw new Error("Expected a skill ID and a Git ref or commit");
  entryPath(entry);
  let source;
  try { source = sourceLocation(request.source); } catch { throw new Error("Expected a Git source without embedded credentials"); }
  const previous = db.prepare("SELECT source,entry,pin FROM installed_skills WHERE id=?").get(id);
  if (previous && (previous.source !== source || previous.entry !== entry))
    throw new Error("An installed skill ID cannot change its origin or entry");
  if ((previous?.pin ?? undefined) !== request.previousPin)
    throw new Error("To change a pin, supply the current previousPin");
  let pin = ref;
  let text: string | undefined;
  let licenseFiles: string[] = [];
  if (!db.prepare("SELECT 1 FROM skill_versions WHERE id=? AND pin=?").get(id, ref)) {
    const temp = await mkdtemp(join(state, "skill-fetch-"));
    try {
      await gitRemote(temp, ["init", "--bare", "--template="], signal);
      await gitRemote(temp, ["fetch", "--depth=1", "--no-tags", "--no-recurse-submodules", "--", source, ref], signal);
      pin = (await gitRemote(temp, ["rev-parse", "--verify", "FETCH_HEAD^{commit}"], signal)).trim();
      const tree = snapshot(temp, pin);
      text = tree.read(entry);
      licenseFiles = tree.files().filter(path => /^(?:LICENSE|LICENCE|COPYING)(?:\.[^/]+)?$/i.test(path));
    } catch { throw new Error("Could not read the selected Git ref and regular SKILL.md"); }
    finally { await rm(temp, { recursive: true, force: true }); }
    skillText(text);
  }
  signal.throwIfAborted();
  db.exec("BEGIN IMMEDIATE");
  try {
    if (db.prepare("SELECT pin FROM installed_skills WHERE id=?").get(id)?.pin !== previous?.pin)
      throw new Error("Skill pin changed concurrently; read the current pin and retry");
    if (text !== undefined) db.prepare("INSERT OR IGNORE INTO skill_versions VALUES (?,?,?,?,?)")
      .run(id, pin, text, createHash("sha256").update(text).digest("hex"), JSON.stringify(licenseFiles));
    db.prepare(`INSERT INTO installed_skills VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET pin=excluded.pin`).run(id, source, entry, pin);
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  return installedSkills(db).find(s => s.id === id)!;
}

export function skillSettings(db: DatabaseSync, repo: string) {
  const rows = db.prepare("SELECT checkId,config FROM skill_checks WHERE repo=?").all(repo);
  return { checks: Object.fromEntries(rows.map(row => [String(row.checkId), JSON.parse(String(row.config))])),
    sources: new Map(db.prepare("SELECT id,pin,text FROM installed_skills JOIN skill_versions USING(id,pin)").all()
      .map(row => [String(row.id), { text: String(row.text), pin: String(row.pin) }])) };
}
