import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Check } from "../plugin-api/index.ts";
import type { ListWatches200Item } from "../protocol/client.ts";
import { fetchHead, sourceLocation } from "../git/remote.ts";
import { getSettings } from "./store.ts";
import { inspect } from "./jobs.ts";
import { ReleaseMonitor } from "./releases.ts";
import { finishMemory, prepareMemory } from "../memory/store.ts";
import { privateChecks } from "../checks/private/loader.ts";
import { snapshot } from "../git/snapshot.ts";
import { restoreIssueState } from "./issues.ts";
import { skillSettings } from "../checks/skills/store.ts";

type AdvertisedHead = Awaited<ReturnType<typeof fetchHead>>;
function headDiagnostic(error: unknown) {
  return (error as NodeJS.ErrnoException).code === "ENOENT" ? "Git executable unavailable" :
    "Could not fetch or prepare advertised Git head; check connectivity, credentials and branch";
}

export class Monitor {
  private db: DatabaseSync;
  private state: string;
  private checks: readonly Check[];
  private byRepo = new Map<string, readonly Check[]>();
  private timer?: NodeJS.Timeout;
  private abort = new AbortController();
  private active = new Map<string, Promise<void>>();
  private configuring = new Map<string, Promise<boolean>>();
  private configDirty = new Set<string>();
  private runningChecks = new Map<string, Promise<string>>();
  private releases?: ReleaseMonitor;
  private localOnly: boolean;
  constructor(db: DatabaseSync, state: string, checks: readonly Check[], allowRegistry = true) {
    this.db = db; this.state = state; this.checks = checks;
    this.localOnly = !allowRegistry;
    db.exec("BEGIN IMMEDIATE");
    try {
      // Upgrade the original local-directory registrations without changing their IDs.
      for (const row of db.prepare("SELECT id,directory FROM repositories WHERE id NOT IN (SELECT repo FROM watches)").all()) {
        db.prepare("INSERT INTO watches(repo,source) VALUES (?,?)").run(row.id, row.directory);
        db.prepare("UPDATE repositories SET directory=? WHERE id=?").run(join(state, "repos", String(row.id)), row.id);
      }
      db.exec("COMMIT");
    } catch (e) { db.exec("ROLLBACK"); throw e; }
    db.exec("UPDATE jobs SET status='pending' WHERE status='running'; UPDATE watches SET nextGit=0");
    if (allowRegistry) this.releases = new ReleaseMonitor(db);
    this.schedule();
  }
  register(input: string) {
    const source = sourceLocation(input);
    const existing = this.db.prepare("SELECT repo FROM watches WHERE source=?").get(source);
    if (existing) return String(existing.repo);
    const repo = randomUUID();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("INSERT INTO repositories VALUES (?,?)").run(repo, join(this.state, "repos", repo));
      this.db.prepare("INSERT INTO watches(repo,source) VALUES (?,?)").run(repo, source);
      this.db.exec("COMMIT");
    } catch (e) { this.db.exec("ROLLBACK"); throw e; }
    this.schedule();
    return repo;
  }
  list(): ListWatches200Item[] {
    return this.db.prepare(`SELECT repo,source,branch,head,lastGit,nextGit,diagnostic,lastRelease,nextRelease,releaseDiagnostic FROM watches ORDER BY rowid`).all().map(row => {
      const current = this.db.prepare(`SELECT checkId,version,status,lastRun,attempts FROM jobs JOIN active_checks USING(repo,checkId,version)
        WHERE repo=? AND revision=? ORDER BY jobs.rowid`).all(row.repo, row.head);
      const packages = this.db.prepare("SELECT name,run,status FROM packages WHERE repo=? AND revision=? ORDER BY name").all(row.repo, row.head);
      return { ...row, current, packages } as unknown as ListWatches200Item;
    });
  }
  check(repo: string, id: string) { return (this.byRepo.get(repo) ?? this.checks).find(c => c.id === id); }
  async runCheck(repo: string, directory: string, revision: string, id: string, explicit: boolean) {
    const check = this.check(repo, id);
    const key = [repo, revision, id, check?.version ?? "unavailable"];
    const token = JSON.stringify(key);
    const running = this.runningChecks.get(token);
    // Explicit callers share the receipt. A poll can move on to a newer SHA
    // while an explicit retry of an older SHA is still running.
    if (running) return explicit ? running : undefined;
    const job = this.db.prepare("SELECT status,lastRun FROM jobs WHERE repo=? AND revision=? AND checkId=? AND version=?").get(...key);
    // A settled model failure waits for a new input or an operator. Interrupted jobs still recover their transcript.
    if (job?.lastRun && (job.status === "completed" || ((check?.model || check?.runtime === "pi") && job.status === "incomplete" && !explicit)))
      return String(job.lastRun);
    if (job) this.db.prepare("UPDATE jobs SET status='running',attempts=attempts+1 WHERE repo=? AND revision=? AND checkId=? AND version=?").run(...key);
    const task = inspect(this.db, repo, directory, revision, id, check, job ? run => {
      this.db.prepare("UPDATE jobs SET status=?,lastRun=? WHERE repo=? AND revision=? AND checkId=? AND version=?")
        .run(run.status, run.id, ...key);
    } : undefined, typeof job?.lastRun === "string" ? job.lastRun : undefined, this.localOnly).then(run => run.id);
    this.runningChecks.set(token, task);
    try { return await task; }
    finally { this.runningChecks.delete(token); }
  }
  settingsChanged() {
    this.db.prepare("UPDATE watches SET nextGit=coalesce(lastGit,0)+?").run(getSettings(this.db).gitPollSeconds * 1000);
    this.releases?.settingsChanged();
    this.schedule();
  }
  async skillsChanged(repo?: string) {
    const watches = repo ? [{ repo }] : this.db.prepare("SELECT repo FROM watches").all();
    await Promise.all(watches.map(async watch => {
      const id = String(watch.repo);
      await this.configure(id);
      if (this.active.has(id)) this.configDirty.add(id);
      this.db.prepare("UPDATE watches SET nextGit=0 WHERE repo=?").run(id);
    }));
    this.schedule();
  }
  async readyForInspection(repo: string) {
    // On startup an explicit request may arrive before the first Git poll.
    if (!this.configuring.has(repo) && !this.byRepo.has(repo)) await this.configure(repo);
    while (this.configuring.has(repo)) await this.configuring.get(repo);
  }
  private schedule() {
    clearTimeout(this.timer);
    if (this.abort.signal.aborted) return;
    const idle = this.db.prepare("SELECT repo,nextGit FROM watches").all().filter(r => !this.active.has(String(r.repo)));
    if (!idle.length) return;
    const next = Math.min(...idle.map(row => Number(row.nextGit)));
    // Node timers have a signed 32-bit delay. Longer configured intervals are re-armed.
    this.timer = setTimeout(() => {
      for (const row of idle) if (Number(row.nextGit) <= Date.now()) void this.poll(String(row.repo));
      this.schedule();
    }, Math.min(2 ** 31 - 1, Math.max(0, next - Date.now())));
    this.timer.unref();
  }
  poll(repo: string) {
    const previous = this.active.get(repo);
    if (previous) return previous;
    const task = this.reconcile(repo).finally(() => { this.active.delete(repo); this.schedule(); });
    this.active.set(repo, task);
    return task;
  }
  private configure(repo: string, advertised?: AdvertisedHead) {
    // Serialize the short local configuration stage, never the fetch or the inspections.
    // Read the retained head and managed settings inside the queue so a late edit
    // cannot restore a previous checkout or overwrite a newer operator selection.
    const previous = this.configuring.get(repo) ?? Promise.resolve(false);
    const task = previous.catch(() => false).then(async () => {
      this.abort.signal.throwIfAborted();
      const watch = this.db.prepare("SELECT directory,head FROM watches JOIN repositories ON repo=id WHERE repo=?").get(repo);
      const revision = advertised?.revision ?? watch?.head;
      if (!watch || typeof revision !== "string" || !revision) return false;
      const directory = String(watch.directory);
      const checks = [...this.checks, ...await privateChecks(this.state, snapshot(directory, revision), directory,
        new Set(this.checks.map(c => c.id)), this.abort.signal, repo, this.localOnly, skillSettings(this.db, repo))];
      this.abort.signal.throwIfAborted();
      this.db.exec("BEGIN IMMEDIATE");
      try {
        const enqueue = this.db.prepare("INSERT OR IGNORE INTO jobs(repo,revision,checkId,version,status) VALUES (?,?,?,?,'pending')");
        const previousChecks = new Map(this.db.prepare("SELECT checkId,version FROM active_checks WHERE repo=?").all(repo)
          .map(c => [String(c.checkId), String(c.version)]));
        const changedConfig = previousChecks.size !== checks.length || checks.some(c => previousChecks.get(c.id) !== c.version);
        this.db.prepare("DELETE FROM active_checks WHERE repo=?").run(repo);
        const activate = this.db.prepare("INSERT INTO active_checks VALUES (?,?,?)");
        for (const check of checks) {
          enqueue.run(repo, revision, check.id, check.version);
          activate.run(repo, check.id, check.version);
          if (previousChecks.get(check.id) !== check.version)
            this.db.prepare("UPDATE issues SET checked='' WHERE repo=? AND checkId=?").run(repo, check.id);
        }
        const indexRequired = !!advertised && prepareMemory(this.db, repo, directory, revision, watch.head ? String(watch.head) : null);
        if (advertised) this.db.prepare(`UPDATE watches SET previousHead=CASE WHEN head IS NOT ? THEN head ELSE previousHead END,
          runsBeforeHead=CASE WHEN head IS NOT ? THEN (SELECT max(rowid) FROM runs) ELSE runsBeforeHead END,
          head=?,branch=? WHERE repo=?`).run(revision, revision, revision, advertised.branch, repo);
        if (watch.head !== revision || changedConfig) restoreIssueState(this.db, repo, revision);
        this.db.exec("COMMIT");
        this.byRepo.set(repo, checks);
        return indexRequired;
      } catch (e) { this.db.exec("ROLLBACK"); throw e; }
    }).catch(error => {
      this.byRepo.delete(repo);
      throw error;
    }).finally(() => { if (this.configuring.get(repo) === task) this.configuring.delete(repo); });
    this.configuring.set(repo, task);
    return task;
  }
  private async reconcile(repo: string) {
    const watch = this.db.prepare("SELECT source,directory,head FROM watches JOIN repositories ON repo=id WHERE repo=?").get(repo);
    if (!watch) return;
    const directory = String(watch.directory);
    let advertised: AdvertisedHead | undefined;
    let diagnostic: string | null = null;
    try { advertised = await fetchHead(directory, String(watch.source), this.abort.signal); }
    catch (e) { diagnostic = headDiagnostic(e); }
    try {
      const indexRequired = await this.configure(repo, advertised);
      if (advertised && watch.head !== advertised.revision) this.releases?.wake(repo);
      if (advertised && indexRequired) await finishMemory(this.db, repo, directory, advertised.revision);
    } catch (e) { diagnostic ??= headDiagnostic(e); }
    try {
      // Old queued jobs still read their own retained objects, even after a rewrite.
      const jobs = this.db.prepare("SELECT revision,checkId,version FROM jobs WHERE repo=? AND status!='completed' ORDER BY rowid").all(repo);
      for (const job of jobs) {
        this.abort.signal.throwIfAborted();
        while (this.configuring.has(repo)) await this.configuring.get(repo);
        const check = this.check(repo, String(job.checkId));
        if (!check || check.version !== job.version) continue;
        await this.runCheck(repo, directory, String(job.revision), check.id, false);
      }
    } catch { diagnostic ??= "Could not complete pending inspection"; }
    const now = Date.now();
    if (diagnostic && this.abort.signal.aborted) diagnostic = "Poll interrupted by worker shutdown";
    this.db.prepare("UPDATE watches SET diagnostic=?,lastGit=?,nextGit=? WHERE repo=?")
      .run(diagnostic, now, this.configDirty.delete(repo) ? 0 : now + getSettings(this.db).gitPollSeconds * 1000, repo);
  }
  async close() {
    await Promise.all([this.stopPolling(), Promise.allSettled(this.configuring.values())]);
  }
  private async stopPolling() {
    clearTimeout(this.timer);
    this.abort.abort();
    await Promise.allSettled([this.releases?.close(), ...this.active.values(), ...this.runningChecks.values()]);
  }
}
