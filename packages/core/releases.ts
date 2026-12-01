import type { DatabaseSync } from "node:sqlite";
import { getSettings } from "./store.ts";
import { inspect } from "./jobs.ts";
import { snapshot } from "../git/snapshot.ts";
import { inventory } from "../checks/packages/inventory.ts";
import { registryReader } from "../checks/packages/registry.mjs";
import { research, releaseVersion, type Metadata } from "../checks/packages/research.ts";
import type { Check } from "../plugin-api/index.ts";
import semver from "semver";
import { isDeepStrictEqual } from "node:util";

export class ReleaseMonitor {
  private db: DatabaseSync;
  private abort = new AbortController();
  private active = new Map<string, Promise<void>>();
  private timer?: NodeJS.Timeout;
  constructor(db: DatabaseSync) {
    this.db = db;
    this.schedule();
  }
  wake(repo: string) {
    this.db.prepare("UPDATE watches SET nextRelease=0 WHERE repo=?").run(repo);
    this.schedule();
  }
  settingsChanged() {
    this.db.prepare("UPDATE watches SET nextRelease=coalesce(lastRelease,0)+?").run(getSettings(this.db).releasePollSeconds * 1000);
    this.schedule();
  }
  private schedule() {
    clearTimeout(this.timer);
    if (this.abort.signal.aborted) return;
    const idle = this.db.prepare(`SELECT repo,head,nextRelease,directory FROM watches JOIN repositories ON repo=id WHERE head IS NOT NULL`)
      .all().filter(row => !this.active.has(String(row.repo)));
    if (!idle.length) return;
    const next = Math.min(...idle.map(row => Number(row.nextRelease)));
    this.timer = setTimeout(() => {
      for (const row of idle) {
        if (Number(row.nextRelease) > Date.now()) continue;
        const repo = String(row.repo);
        const task = this.poll(repo, String(row.directory), String(row.head)).finally(() => {
          this.active.delete(repo); this.schedule();
        });
        this.active.set(repo, task);
      }
      this.schedule();
    }, Math.min(2 ** 31 - 1, Math.max(0, next - Date.now())));
    this.timer.unref();
  }
  private async poll(repo: string, directory: string, revision: string) {
    let diagnostic: string | null = null;
    try {
      const source = snapshot(directory, revision);
      const { dependencies, manifests } = inventory(source);
      if (dependencies.size) {
        const reader = await registryReader(source.files().includes(".npmrc") ? source.read(".npmrc") : undefined);
        for (const [name, deps] of dependencies) {
          this.abort.signal.throwIfAborted();
          const previous = this.db.prepare(`SELECT revision,metadata,version,status FROM packages WHERE repo=? AND name=?
            ORDER BY (revision=?) DESC,rowid DESC LIMIT 1`).get(repo, name, revision);
          const old: Metadata | null = previous?.metadata ? JSON.parse(String(previous.metadata)) : null;
          let metadata = old;
          let check: Check;
          try {
            const raw = await reader(name, this.abort.signal);
            metadata = { ...raw, versions: raw.versions.filter(v => !!semver.valid(v)).sort(semver.compare) };
            const sameRegistry = old?.url === metadata.url;
            const newVersions = sameRegistry ? metadata.versions.filter(v => !old!.versions.includes(v)) : [];
            if (previous?.revision === revision && previous.version === releaseVersion && previous.status === "completed" &&
                isDeepStrictEqual(old, metadata)) continue;
            check = research(name, deps, manifests, metadata, newVersions);
          } catch {
            this.abort.signal.throwIfAborted();
            check = { apiVersion: 1, id: "package-releases", version: releaseVersion, triggers: ["release"],
              inspect: () => ({ status: "incomplete", findings: [], examined: deps.map(d => ({ path: d.manifest, detail: `Read declaration of ${name}` })),
                diagnostics: ["Registry metadata unavailable; check registry configuration, connectivity and credentials"] }) };
          }
          await inspect(this.db, repo, directory, revision, check.id, check, run => {
            this.db.prepare(`INSERT INTO packages VALUES (?,?,?,?,?,?,?) ON CONFLICT(repo,revision,name) DO UPDATE SET
              metadata=excluded.metadata,version=excluded.version,run=excluded.run,status=excluded.status`)
              .run(repo, revision, name, metadata ? JSON.stringify(metadata) : null, releaseVersion, run.id, run.status);
          });
        }
      }
    } catch { diagnostic = "Package inventory or registry configuration unavailable"; }
    const now = Date.now();
    // A Git update while registry I/O was in flight owns the current deadline.
    this.db.prepare("UPDATE watches SET lastRelease=?,nextRelease=?,releaseDiagnostic=? WHERE repo=? AND head=?")
      .run(now, now + getSettings(this.db).releasePollSeconds * 1000, diagnostic, repo, revision);
  }
  async close() {
    clearTimeout(this.timer); this.abort.abort();
    await Promise.allSettled(this.active.values());
  }
}
