import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { get } from "node:http";
import { promisify } from "node:util";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stripTypeScriptTypes } from "node:module";
import { firefox } from "playwright";
import { parse } from "yaml";
import { startWorker } from "../apps/worker/service.ts";
import { prepareFixture } from "../evals/fixture.ts";
import type { Check } from "../packages/plugin-api/index.ts";
import type * as WorkerClient from "../packages/protocol/client.ts";

declare global { interface Window { client: typeof WorkerClient } }
const exec = promisify(execFile);
// Seed distinguishable rows through the plugin boundary. This measures client/worker behavior only.
const seed: Check = { apiVersion: 1, id: "contract-proof", version: "1", triggers: ["snapshot"],
  inspect: () => ({ status: "completed", examined: [{ path: "pricing.ts", detail: "contract test seed" }], diagnostics: [],
    findings: ["needs review", "other"].map((tag, i) => ({ key: `id-${i}`, summary: "Client proof", tags: [tag],
      claim: { kind: "example", subject: { path: "pricing.ts", symbol: "seed" } }, evidence: [] })) }) };

test("packed CLI and generated Firefox client share filtering, validation and persistent disjoint edits", async () => {
  const fixture = prepareFixture("evals/cases/fee-policy/snapshot");
  const db = join(fixture.root, "worker.sqlite");
  let worker = await startWorker(db, 0, [seed]);
  const browser = await firefox.launch();
  try {
    const install = join(fixture.root, "fresh-install");
    mkdirSync(install);
    const pack = await exec("npm", ["pack", "--json", "--pack-destination", install]);
    const tar = JSON.parse(pack.stdout)[0].filename;
    await exec("npm", ["install", "--no-audit", "--no-fund", "--prefix", install, join(install, tar)]);
    const cli = async (...args: string[]) => (await exec(join(install, "node_modules/.bin/code-crawler"), args,
      { env: { ...process.env, CRAWLER_PORT: new URL(worker.url).port } })).stdout.trim();
    const help = await cli("--help");
    const spec = parse(readFileSync("packages/protocol/openapi.yaml", "utf8"));
    const ids = Object.values(spec.paths as Record<string, Record<string, { operationId: string }>>)
      .flatMap(methods => Object.values(methods).map(op => op.operationId.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase()));
    assert.deepEqual(help.split("\n").map(line => line.split("\t")[0]).sort(), [...ids, "start", "status", "stop", "startup-unit"].sort());
    assert.match(await cli("list-findings", "--help"), /--tag <string>/);
    const { id: repo } = JSON.parse(await cli("register-repository", "--directory", fixture.directory));
    const { id: run } = JSON.parse(await cli("inspect-repository", "--repo", repo, "--check", seed.id));
    await cli("select-repository", "--repo", repo);
    assert.deepEqual(JSON.parse(await cli("get-selection")), { repo });
    const [tracked] = JSON.parse(await cli("list-issues", "--tag", "needs review"));
    assert.equal(tracked.finding.key, "id-0");
    const { cursor } = JSON.parse(await cli("get-changes"));
    const change = cli("get-changes", "--since", cursor);
    await cli("edit-tag", "--repo", repo, "--issue", tracked.id, "--action", "add", "--tag", "triaged");
    assert.notEqual(JSON.parse(await change).cursor, cursor);
    const list = JSON.parse(await cli("list-findings", "--run", run)) as { key: string }[];
    assert.deepEqual(list.map(f => f.key), ["id-0", "id-1"]);
    assert.deepEqual(JSON.parse(await cli("list-findings", "--run", run, "--tag", "needs review")).map((f: { key: string }) => f.key), ["id-0"]);
    const page = await browser.newPage();
    // Serve only the test entry document and generated JS through the test harness.
    // All API requests go to the real worker at its normal origin.
    const js = stripTypeScriptTypes(readFileSync("packages/protocol/client.ts", "utf8"));
    await page.route("**/__contract.js", route => route.fulfill({ contentType: "text/javascript", body: js }));
    await page.route("**/__contract", route => route.fulfill({ contentType: "text/html",
      body: '<script type="module">import * as client from "/__contract.js"; window.client = client;</script>' }));
    await page.goto(`${worker.url}/__contract`);
    await page.waitForFunction(() => !!window.client);
    const filtered = await page.evaluate(run => window.client.listFindings({ run, tag: "needs review" }), run);
    assert.equal(filtered.status, 200);
    assert.ok(Array.isArray(filtered.data));
    assert.deepEqual(filtered.data.map(f => f.key), ["id-0"]);
    const [mutation] = await Promise.all([page.evaluate(() => window.client.updateSettings({ gitPollSeconds: 17 })),
      cli("update-settings", "--release-poll-seconds", "42")]);
    assert.equal(mutation.status, 200);
    const expected = { gitPollSeconds: 17, releasePollSeconds: 42 };
    assert.deepEqual(JSON.parse(await cli("get-settings")), expected);
    const unrelated = await browser.newPage();
    await unrelated.route("http://localhost:37499/outside", route => route.fulfill({ contentType: "text/html", body: "<title>Unrelated origin</title>" }));
    await unrelated.goto("http://localhost:37499/outside");
    const blocked = await unrelated.evaluate(async ({ url, run }) => {
      const read = await fetch(`${url}/v1/findings?run=${run}`).then(() => false, () => true);
      const write = await fetch(`${url}/v1/settings`, { method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ gitPollSeconds: 999 }) }).then(() => false, () => true);
      return { read, write };
    }, { url: worker.url, run });
    assert.deepEqual(blocked, { read: true, write: true });
    const wrongHost = await new Promise(resolve => {
      get(worker.url + "/v1/settings", { headers: { host: "different.invalid" } }, response => {
        response.resume(); resolve(response.statusCode);
      });
    });
    assert.equal(wrongHost, 403);
    assert.deepEqual(JSON.parse(await cli("get-settings")), expected);
    const invalid = await page.evaluate(() => window.client.updateSettings({ gitPollSeconds: 0 }));
    assert.equal(invalid.status, 400);
    assert.ok("error" in invalid.data);
    await assert.rejects(cli("update-settings", "--git-poll-seconds=-1"), /HTTP 400/);
    const port = Number(new URL(worker.url).port);
    await worker.close();
    worker = await startWorker(db, port, [seed]);
    await page.reload();
    await page.waitForFunction(() => !!window.client);
    assert.deepEqual(await page.evaluate(async () => (await window.client.getSettings()).data), expected);
    assert.deepEqual(JSON.parse(await cli("get-settings")), expected);
    console.log(JSON.stringify({ client: "Firefox", version: browser.version(), run, cliAndBrowserKeys: ["id-0"],
      excludedKey: "id-1", settingsAfterRestart: expected, validation: 400, installedHelpOperations: ids.length }));
    const env = { ...process.env, CRAWLER_STATE: join(install, "state"), CRAWLER_PORT: "0", PI_CODING_AGENT_DIR: join(install, "pi") };
    const plugin = join(install, "private-check");
    mkdirSync(plugin); mkdirSync(env.CRAWLER_STATE);
    writeFileSync(join(env.CRAWLER_STATE, "checks.json"), JSON.stringify({ checks: { "install-proof": plugin } }));
    writeFileSync(join(plugin, "helper.mjs"), 'export default "First helper";');
    writeFileSync(join(plugin, "index.mjs"), `import note from "./helper.mjs";
export default {id:"install-proof",version:"1",apiVersion:1,triggers:["snapshot"],inspect(s){
  return {status:"completed",findings:[],examined:[{path:"pricing.ts",detail:s.read("pricing.ts").split("\\n")[0]}],diagnostics:[note]};
}};`);
    const bin = join(install, "node_modules/.bin/code-crawler");
    const lifecycle = async (command: string) => JSON.parse((await exec(bin, [command], { env })).stdout);
    const started = await Promise.all([lifecycle("start"), lifecycle("start")]);
    try {
      assert.equal(started[0].pid, started[1].pid);
      assert.deepEqual(await lifecycle("status"), started[0]);
      const watch = await fetch(started[0].url + "/v1/watches", { method: "POST",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ source: fixture.directory }) });
      assert.equal(watch.status, 200);
      const { setTimeout: delay } = await import("node:timers/promises");
      const signal = AbortSignal.timeout(20000);
      let firstRun: string | undefined;
      for (;;) {
        const [watch] = await (await fetch(started[0].url + "/v1/watches", { signal })).json();
        const job = watch.current?.find((j: {checkId: string}) => j.checkId === "install-proof");
        if (job?.status === "completed" && job.lastRun !== firstRun) {
          const record = await (await fetch(started[0].url + "/v1/check-runs/" + job.lastRun)).json();
          assert.equal(record.revision, fixture.revision);
          if (firstRun) { assert.deepEqual(record.diagnostics, ["Changed helper"]); break; }
          assert.deepEqual(record.diagnostics, ["First helper"]);
          firstRun = job.lastRun;
          writeFileSync(join(plugin, "helper.mjs"), 'export default "Changed helper";');
          await fetch(started[0].url + "/v1/settings", { method: "PATCH", headers: { "content-type": "application/json" },
            body: JSON.stringify({ gitPollSeconds: 1 }) });
        }
        await delay(50, undefined, { signal });
      }
    } finally { await lifecycle("stop"); }
    const restarted = await lifecycle("start");
    try {
      assert.notEqual(restarted.pid, started[0].pid);
      const [watch] = await (await fetch(restarted.url + "/v1/watches")).json();
      assert.equal(watch.head, fixture.revision);
      console.log(JSON.stringify({ detachedPid: started[0].pid, secondStartPid: started[1].pid, restartedPid: restarted.pid,
        restoredRevision: watch.head }));
    } finally { await lifecycle("stop"); }
  } finally { await browser.close(); await worker.close(); fixture.close(); }
});
