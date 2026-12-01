import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { git } from "../packages/git/snapshot.ts";
import { prepareFixture } from "../evals/fixture.ts";
import { openStore } from "../packages/core/store.ts";
import { Monitor } from "../packages/core/monitor.ts";
import { documentedCharge } from "../packages/checks/documented-charge.ts";

test("Git uses host credentials without prompting; private failure does not stall the healthy repo or expose the secret", async () => {
  const trial = prepareFixture("evals/cases/fee-policy/snapshot");
  const home = mkdtempSync(join(tmpdir(), "crawler-credentials-"));
  const originalHome = process.env.HOME;
  const originalConfig = process.env.XDG_CONFIG_HOME;
  process.env.HOME = home;
  process.env.XDG_CONFIG_HOME = home;
  const bare = join(trial.root, "upstream.git");
  execFileSync("git", ["clone", "--bare", "--quiet", trial.directory, bare]);
  git(bare, ["update-server-info"]);
  const sentinel = "synthetic-git-secret";
  const auth = `Basic ${Buffer.from("reader:" + sentinel).toString("base64")}`;
  let authenticated = false;
  let denied = false;
  const remote = createServer((req, res) => {
    const url = new URL(req.url!, "http://localhost");
    if (!url.pathname.startsWith("/good/") || req.headers.authorization !== auth) {
      if (url.pathname.startsWith("/bad/")) denied = true;
      res.writeHead(401, { "www-authenticate": 'Basic realm="fixture"' }).end(sentinel);
      return;
    }
    authenticated = true;
    const file = resolve(bare, url.pathname.slice("/good/".length));
    if (!file.startsWith(bare + sep)) { res.writeHead(404).end(); return; }
    try { res.end(readFileSync(file)); } catch { res.writeHead(404).end(); }
  });
  remote.listen(0, "127.0.0.1");
  await once(remote, "listening");
  const origin = `http://127.0.0.1:${(remote.address() as { port: number }).port}`;
  writeFileSync(join(home, ".gitconfig"), "[credential]\n\thelper = store\n\tuseHttpPath = true\n");
  writeFileSync(join(home, ".git-credentials"), origin.replace("://", `://reader:${sentinel}@`) + "/good\n", { mode: 0o600 });
  const db = openStore(join(trial.root, "worker.sqlite"));
  const monitor = new Monitor(db, trial.root, [documentedCharge]);
  try {
    const bad = monitor.register(origin + "/bad"), good = monitor.register(origin + "/good");
    await Promise.all([monitor.poll(bad), monitor.poll(good)]);
    const rows = monitor.list();
    assert.ok(denied && authenticated);
    assert.ok(rows.find(r => r.repo === bad)?.diagnostic);
    assert.equal(rows.find(r => r.repo === good)?.current[0].status, "completed");
    assert.doesNotMatch(JSON.stringify(rows), new RegExp(sentinel));
    assert.equal(readFileSync(join(trial.root, "worker.sqlite")).includes(Buffer.from(sentinel)), false);
  } finally {
    await monitor.close(); db.close(); remote.close(); await once(remote, "close"); trial.close();
    rmSync(home, { recursive: true, force: true });
    if (originalHome === undefined) delete process.env.HOME; else process.env.HOME = originalHome;
    if (originalConfig === undefined) delete process.env.XDG_CONFIG_HOME; else process.env.XDG_CONFIG_HOME = originalConfig;
  }
});
