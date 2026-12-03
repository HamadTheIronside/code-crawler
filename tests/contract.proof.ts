import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { get } from "node:http";
import { promisify } from "node:util";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { stripTypeScriptTypes } from "node:module";
import { firefox } from "playwright";
import { parse } from "yaml";
import { startWorker } from "../apps/worker/service.ts";
import { prepareFixture } from "../evals/fixture.ts";
import { git } from "../packages/git/snapshot.ts";
import type { Check } from "../packages/plugin-api/index.ts";
import type * as WorkerClient from "../packages/protocol/client.ts";
import { activateStartup } from "./native-startup.ts";
import { setTimeout as delay } from "node:timers/promises";

declare global { interface Window { client: typeof WorkerClient } }
const exec = promisify(execFile);
// Seed distinguishable rows through the plugin boundary. This measures client/worker behavior only.
const seed: Check = { apiVersion: 1, id: "contract-proof", version: "1", triggers: ["snapshot"],
  inspect: () => ({ status: "completed", examined: [{ path: "pricing.ts", detail: "contract test seed" }], diagnostics: [],
    findings: ["needs review", "other"].map((tag, i) => ({ key: `id-${i}`, summary: "Client proof", tags: [tag],
      claim: { kind: "example", subject: { path: "pricing.ts", symbol: "seed" } }, evidence: [] })) }) };

test("packed CLI and generated Firefox client share filtering, validation and persistent disjoint edits", async t => {
  const fixture = prepareFixture("evals/cases/fee-policy/snapshot");
  const db = join(fixture.root, "worker.sqlite");
  let worker = await startWorker(db, 0, [seed]);
  const browser = await firefox.launch();
  try {
    const install = join(fixture.root, "fresh-install");
    mkdirSync(install);
    // On Windows npm's .cmd shim cannot be launched with execFile.
    const npm = (args: string[]) => process.env.npm_execpath ?
      exec(process.execPath, [process.env.npm_execpath, ...args]) : exec("npm", args);
    const pack = await npm(["pack", "--json", "--pack-destination", install]);
    const tar = JSON.parse(pack.stdout)[0].filename;
    await npm(["install", "--no-audit", "--no-fund", "--prefix", install, join(install, tar)]);
    const manifest = JSON.parse(readFileSync(join(install, "node_modules/code-crawler/package.json"), "utf8"));
    const entry = resolve(install, "node_modules/code-crawler", manifest.bin["code-crawler"]);
    const installed = (args: string[], env: NodeJS.ProcessEnv) => process.platform === "win32" ?
      exec(process.execPath, [entry, ...args], { env }) : exec(join(install, "node_modules/.bin/code-crawler"), args, { env });
    const cli = async (...args: string[]) => (await installed(args,
      { ...process.env, CRAWLER_PORT: new URL(worker.url).port })).stdout.trim();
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
    const { stdout: committedSource } = await exec("git", ["cat-file", "blob", `${fixture.revision}:pricing.ts`],
      { cwd: fixture.directory });
    assert.deepEqual(JSON.parse(await cli("get-source", "--revision", fixture.revision, "--path", "pricing.ts")), {
      revision: fixture.revision, path: "pricing.ts", text: committedSource });
    assert.equal(JSON.parse(await cli("get-source-diff", "--revision", fixture.revision, "--path", "pricing.ts")).status, "no-parent");
    const [tracked] = JSON.parse(await cli("list-issues", "--tag", "needs review"));
    assert.equal(tracked.finding.key, "id-0");
    const markdown = await cli("get-finding-markdown", "--issue", tracked.id);
    assert.match(markdown, /^## Finding\n/);
    assert.ok(markdown.includes(fixture.revision) && markdown.includes("Client proof"));
    assert.equal(markdown, await (await fetch(worker.url + "/v1/finding-markdown?" +
      new URLSearchParams({ repo, issue: tracked.id }))).text());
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
    const env = { ...process.env, CRAWLER_STATE: join(fixture.root, "state"), CRAWLER_PORT: "0", PI_CODING_AGENT_DIR: join(install, "pi") };
    const plugin = join(install, "private-check");
    mkdirSync(plugin); mkdirSync(env.CRAWLER_STATE);
    writeFileSync(join(env.CRAWLER_STATE, "checks.json"), JSON.stringify({ checks: { "install-proof": plugin } }));
    writeFileSync(join(plugin, "helper.mjs"), 'export default "First helper";');
    writeFileSync(join(plugin, "index.mjs"), `import note from "./helper.mjs";
export default {id:"install-proof",version:"1",apiVersion:1,triggers:["snapshot"],inspect(s){
  return {status:"completed",findings:[],examined:[{path:"pricing.ts",detail:s.read("pricing.ts").split("\\n")[0]}],diagnostics:[note]};
}};`);
    const lifecycle = async (command: string) => JSON.parse((await installed([command], env)).stdout);
    const started = await Promise.all([lifecycle("start"), lifecycle("start")]);
    try {
      assert.equal(started[0].pid, started[1].pid);
      assert.deepEqual(await lifecycle("status"), started[0]);
      const watch = await fetch(started[0].url + "/v1/watches", { method: "POST",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ source: fixture.directory }) });
      assert.equal(watch.status, 200);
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
      const installedPage = await browser.newPage();
      t.diagnostic("Installed worker completed the changed helper; opening its local web bundle");
      installedPage.on("pageerror", e => t.diagnostic(e.message));
      const document = await installedPage.goto(started[0].url);
      assert.equal(document?.status(), 200);
      await installedPage.getByRole("button", { name: /fee documents/ }).click();
      await installedPage.getByRole("button", { name: `Read source at ${fixture.revision.slice(0, 9)}` }).first().click();
      assert.match(await installedPage.getByLabel("Source of pricing.ts").innerText(), /return 500/);
      assert.equal(await installedPage.evaluate(() => location.origin), started[0].url);
      const installedWatches = await (await fetch(started[0].url + "/v1/watches")).json();
      const realIssues = await (await fetch(started[0].url + "/v1/issues?repo=" + installedWatches[0].repo)).json();
      assert.ok(realIssues.some((i: { finding: { claim: { kind: string }; evidence: {revision: string}[] } }) =>
        i.finding.claim.kind === "stale-comment" && i.finding.evidence.every(c => c.revision === fixture.revision)));
      const skill = prepareFixture("evals/skills/acronym");
      try {
        const { stdout } = await installed(["install-skill", "--id", "glossary", "--source", skill.directory,
          "--ref", "HEAD", "--entry", "SKILL.md"], env);
        assert.equal(JSON.parse(stdout).pin, skill.revision);
        const params = ["--repo", installedWatches[0].repo, "--check", "manual-docs", "--skill", "installed:glossary",
          "--task", "Find unexplained acronyms.", "--include", '["manuals/**/*.md"]'];
        const preview = JSON.parse((await installed(["validate-skill-check", ...params], env)).stdout);
        assert.deepEqual([preview.revision, preview.eligibleFiles], [fixture.revision, 0]);
        await installed(["enable-skill-check", ...params], env);
        await installedPage.getByRole("button", { name: "Settings", exact: true }).click();
        await installedPage.getByRole("button", { name: "Manage skill checks", exact: true }).click();
        await installedPage.getByRole("button", { name: "manual-docs · completed", exact: true }).click();
        await installedPage.getByText("installed:glossary · 0 of 0 scoped files read", { exact: true }).waitFor();
        const catalog = async () => JSON.parse((await installed(["list-installed-skills"], env)).stdout)[0];
        const original = await catalog();
        await installedPage.getByText(original.digest, { exact: true }).waitFor();
        await installedPage.getByText(skill.revision, { exact: true }).waitFor();
        writeFileSync(join(skill.directory, "SKILL.md"), "# Glossary\nCheck first uses in instructions.\n");
        git(skill.directory, ["add", "SKILL.md"]);
        git(skill.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Revise instructions"]);
        const updatedPin = git(skill.directory, ["rev-parse", "HEAD"]).trim();
        await installedPage.getByText("Install or update a Git skill", { exact: true }).click();
        await installedPage.getByRole("button", { name: "Update glossary" }).click();
        await installedPage.getByRole("button", { name: "Apply selected pin" }).click();
        await installedPage.getByText(`glossary installed at ${updatedPin.slice(0, 9)}.`, { exact: true }).waitFor();
        assert.equal((await catalog()).pin, updatedPin);
        await installedPage.getByRole("button", { name: `Restore ${skill.revision.slice(0, 9)}` }).click();
        await installedPage.getByRole("button", { name: "Apply selected pin" }).click();
        await installedPage.getByText(`glossary installed at ${skill.revision.slice(0, 9)}.`, { exact: true }).waitFor();
        assert.equal((await catalog()).pin, skill.revision);
        await installedPage.getByText("Manage checks for this watch", { exact: true }).click();
        await installedPage.getByRole("button", { name: "Edit manual-docs" }).click();
        assert.equal(await installedPage.getByLabel("Include paths (one glob per line)", { exact: true }).inputValue(), "manuals/**/*.md");
        await installedPage.getByRole("button", { name: "Preview scope" }).click();
        await installedPage.getByText(/0 matching files at .*No model was run/).waitFor();
        const browserCheck = "browser-docs";
        const saved = async () => JSON.parse((await installed(["list-skill-checks", "--repo", installedWatches[0].repo], env)).stdout);
        await installedPage.getByLabel("Check ID", { exact: true }).fill(browserCheck);
        await installedPage.getByLabel("Exclude paths (optional, one glob per line)", { exact: true }).fill("manuals/archive/**");
        await installedPage.getByRole("button", { name: "Enable check", exact: true }).click();
        await installedPage.getByText("browser-docs enabled on this watch.", { exact: true }).waitFor();
        assert.deepEqual((await saved())[browserCheck], { skill: "installed:glossary", task: "Find unexplained acronyms.",
          include: ["manuals/**/*.md"], exclude: ["manuals/archive/**"] });
        await installedPage.getByRole("button", { name: "Edit browser-docs" }).click();
        await installedPage.getByLabel("Review task", { exact: true }).fill("Check first uses in the manual.");
        await installedPage.getByRole("button", { name: "Save check", exact: true }).click();
        await installedPage.getByText("browser-docs enabled on this watch.", { exact: true }).waitFor();
        assert.equal((await saved())[browserCheck].task, "Check first uses in the manual.");
        await installedPage.getByRole("button", { name: "Disable browser-docs" }).click();
        await installedPage.getByText("browser-docs disabled. Saved findings remain available.", { exact: true }).waitFor();
        assert.ok(!Object.hasOwn(await saved(), browserCheck));
        await installedPage.setViewportSize({ width: 360, height: 800 });
        assert.ok(await installedPage.evaluate(() => window.document.documentElement.scrollWidth <= innerWidth));
      } finally { skill.close(); }
      await installedPage.close();
      t.diagnostic("Installed web page and revision-grounded issue verified");
    } finally { await lifecycle("stop"); }
    await t.test("native user startup runs the packed worker", {
      skip: process.env.CRAWLER_TEST_NATIVE_STARTUP !== "1" && "Requires an interactive OS user/service manager; opt in with CRAWLER_TEST_NATIVE_STARTUP=1",
    }, async () => {
      const { stdout } = await installed(["startup-unit"], env);
      const cleanup = await activateStartup(install, stdout);
      try {
        let owner;
        const signal = AbortSignal.timeout(30000);
         while (!owner) {
          try { owner = await lifecycle("status"); }
          catch { await delay(50, undefined, { signal }); }
         }
         assert.notEqual(owner.pid, started[0].pid);
         assert.deepEqual(await lifecycle("start"), owner);
         const [watch] = JSON.parse((await installed(["list-watches"], env)).stdout);
         assert.equal(watch.head, fixture.revision);
         const { stdout: restored } = await installed(["list-issues", "--repo", watch.repo], env);
         assert.ok(JSON.parse(restored).some((i: { finding: { claim: { kind: string }; evidence: {revision: string}[] } }) =>
           i.finding.claim.kind === "stale-comment" && i.finding.evidence.length > 0 &&
           i.finding.evidence.every(c => c.revision === fixture.revision)));
         console.log(JSON.stringify({ nativeStartup: process.platform, ownerPid: owner.pid, restoredRevision: watch.head }));
        await lifecycle("stop");
      } finally { await cleanup(); }
    });
    const restarted = await lifecycle("start");
    try {
      assert.notEqual(restarted.pid, started[0].pid);
      const [watch] = await (await fetch(restarted.url + "/v1/watches")).json();
      assert.equal(watch.head, fixture.revision);
      const restored = JSON.parse((await installed(["list-skill-checks", "--repo", watch.repo], env)).stdout);
      assert.equal(restored["manual-docs"].skill, "installed:glossary");
      console.log(JSON.stringify({ detachedPid: started[0].pid, secondStartPid: started[1].pid, restartedPid: restarted.pid,
        restoredRevision: watch.head }));
    } finally { await lifecycle("stop"); }
  } finally { await browser.close(); await worker.close(); fixture.close(); }
});
