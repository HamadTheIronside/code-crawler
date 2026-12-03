import { DatabaseSync } from "node:sqlite";
import type { Settings } from "../protocol/client.ts";

const migrations = [
  `CREATE TABLE repositories(id TEXT PRIMARY KEY, directory TEXT NOT NULL UNIQUE);
   CREATE TABLE runs(id TEXT PRIMARY KEY, repo TEXT NOT NULL REFERENCES repositories(id), record TEXT NOT NULL);
   CREATE TABLE findings(run TEXT NOT NULL REFERENCES runs(id), key TEXT NOT NULL, record TEXT NOT NULL, PRIMARY KEY(run,key));`,
  `CREATE TABLE settings(name TEXT PRIMARY KEY, seconds INTEGER NOT NULL CHECK(seconds > 0));
   INSERT INTO settings VALUES ('gitPollSeconds',300),('releasePollSeconds',3600);`,
  `CREATE TABLE watches(repo TEXT PRIMARY KEY REFERENCES repositories(id), source TEXT UNIQUE NOT NULL,
      branch TEXT, head TEXT, lastGit INTEGER, nextGit INTEGER NOT NULL DEFAULT 0, diagnostic TEXT);
   CREATE TABLE jobs(repo TEXT NOT NULL REFERENCES watches(repo), revision TEXT NOT NULL, checkId TEXT NOT NULL,
      version TEXT NOT NULL, status TEXT NOT NULL, lastRun TEXT REFERENCES runs(id), attempts INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(repo,revision,checkId,version));`,
  `ALTER TABLE watches ADD COLUMN lastRelease INTEGER;
   ALTER TABLE watches ADD COLUMN nextRelease INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE watches ADD COLUMN releaseDiagnostic TEXT;
   CREATE TABLE packages(repo TEXT NOT NULL REFERENCES watches(repo), revision TEXT NOT NULL, name TEXT NOT NULL,
      metadata TEXT, version TEXT NOT NULL, run TEXT NOT NULL REFERENCES runs(id), status TEXT NOT NULL,
      PRIMARY KEY(repo,revision,name));`,
  `CREATE TABLE memory(repo TEXT NOT NULL REFERENCES watches(repo), revision TEXT NOT NULL, version TEXT NOT NULL,
      status TEXT NOT NULL, payload TEXT NOT NULL, transitions TEXT NOT NULL, PRIMARY KEY(repo,revision));`,
  `CREATE TABLE active_checks(repo TEXT NOT NULL, checkId TEXT NOT NULL, version TEXT NOT NULL, PRIMARY KEY(repo,checkId));
   INSERT INTO active_checks SELECT repo,checkId,version FROM jobs GROUP BY repo,checkId HAVING rowid=max(rowid);`,
  `CREATE TABLE issues(id TEXT PRIMARY KEY,repo TEXT NOT NULL,checkId TEXT NOT NULL,key TEXT NOT NULL,
       lastRun TEXT NOT NULL,lastSeen TEXT NOT NULL,checked TEXT NOT NULL,status TEXT NOT NULL,correctedAt TEXT,
       resolutionEvidence TEXT NOT NULL DEFAULT '[]', UNIQUE(repo,checkId,key));
   CREATE TABLE tag_edits(issue TEXT NOT NULL REFERENCES issues(id),tag TEXT NOT NULL,present INTEGER NOT NULL,PRIMARY KEY(issue,tag));
   CREATE TABLE run_corrections(run TEXT PRIMARY KEY REFERENCES runs(id),record TEXT NOT NULL);
   INSERT INTO issues(id,repo,checkId,key,lastRun,lastSeen,checked,status)
   SELECT lower(hex(randomblob(16))),r.repo,json_extract(r.record,'$.check'),f.key,r.id,
       json_extract(r.record,'$.revision'),json_extract(r.record,'$.revision'),
       CASE WHEN EXISTS(SELECT 1 FROM jobs j JOIN watches w ON w.repo=j.repo AND w.head=j.revision
                         WHERE j.lastRun=r.id) OR EXISTS(SELECT 1 FROM packages p JOIN watches w ON w.repo=p.repo AND w.head=p.revision
                         WHERE p.run=r.id) THEN 'open' ELSE 'needs recheck' END
     FROM runs r JOIN findings f ON f.run=r.id GROUP BY r.repo,json_extract(r.record,'$.check'),f.key HAVING r.rowid=max(r.rowid);`,
  `CREATE TABLE selection(slot INTEGER PRIMARY KEY CHECK(slot=1),repo TEXT NOT NULL REFERENCES repositories(id));`,
  `CREATE TABLE skill_versions(id TEXT NOT NULL, pin TEXT NOT NULL, text TEXT NOT NULL, digest TEXT NOT NULL, licenseFiles TEXT NOT NULL,
      PRIMARY KEY(id,pin));
   CREATE TABLE installed_skills(id TEXT PRIMARY KEY, source TEXT NOT NULL, entry TEXT NOT NULL, pin TEXT NOT NULL,
      FOREIGN KEY(id,pin) REFERENCES skill_versions(id,pin));
   CREATE TABLE skill_checks(repo TEXT NOT NULL REFERENCES watches(repo), checkId TEXT NOT NULL, config TEXT NOT NULL,
      PRIMARY KEY(repo,checkId));`,
  `ALTER TABLE issues ADD COLUMN skillPassageOwner TEXT;
    CREATE INDEX findings_by_key ON findings(key);`,
  `ALTER TABLE watches ADD COLUMN previousHead TEXT;`,
  `ALTER TABLE watches ADD COLUMN runsBeforeHead INTEGER;`,
];

export function openStore(database: string) {
  const db = new DatabaseSync(database);
  try {
    db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    const version = Number(db.prepare("PRAGMA user_version").get()?.user_version);
    if (version > migrations.length) throw new Error("Worker state requires a newer code-crawler");
    for (let i = version; i < migrations.length; i++) db.exec(`${migrations[i]} PRAGMA user_version=${i + 1};`);
    db.exec("COMMIT");
    return db;
  } catch (e) { db.close(); throw e; }
}

export function getSettings(db: DatabaseSync): Settings {
  const rows = db.prepare("SELECT name,seconds FROM settings").all();
  return Object.fromEntries(rows.map(r => [r.name, r.seconds])) as Settings;
}

export function updateSettings(db: DatabaseSync, changes: Partial<Settings>) {
  const update = db.prepare("UPDATE settings SET seconds=? WHERE name=?");
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const [name, seconds] of Object.entries(changes)) update.run(seconds, name);
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  return getSettings(db);
}
