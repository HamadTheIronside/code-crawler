import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test, { type TestContext } from "node:test";
import { promisify } from "node:util";
import { startWorker } from "../apps/worker/service.ts";
import { prepareFixture } from "../evals/fixture.ts";
import { git } from "../packages/git/snapshot.ts";
import type { ListWatches200Item } from "../packages/protocol/client.ts";

const exec = promisify(execFile);
const config = { skill: "installed:manual", task: "Review the manual", include: ["README.md", "docs/*.md"] };

function commitFile(directory: string, file: string, text: string) {
  writeFileSync(join(directory, file), text);
  git(directory, ["add", file]);
  git(directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", file],
    { GIT_AUTHOR_DATE: "2001-02-01T00:00:00Z", GIT_COMMITTER_DATE: "2001-02-01T00:00:00Z" });
  return git(directory, ["rev-parse", "HEAD"]).trim();
}

async function setup(t: TestContext) {
  const watch = prepareFixture("evals/skills/acronym"), skill = prepareFixture("evals/skills/acronym");
  mkdirSync(join(watch.directory, "docs"));
  const revision = commitFile(watch.directory, "docs/setup.md", "Turn the meter on.\n");
  const lists: string[][] = [];
  // Script only successful ordinary source reads; the peer never proposes an excluded path.
  const transport = createServer(async (req, res) => {
    const bytes: Buffer[] = [];
    for await (const chunk of req) bytes.push(chunk);
    const request = JSON.parse(Buffer.concat(bytes).toString());
    const results = request.messages.filter((m: {role: string}) => m.role === "tool");
    const paths: string[] = results.length ? JSON.parse(results[0].content) : [];
    if (results.length === 1) lists.push(paths);
    const name = !results.length ? "list_sources" : results.length <= paths.length ? "read_source" : "submit_review";
    const args = name === "read_source" ? { path: paths[results.length - 1] } :
      name === "submit_review" ? { findings: [], diagnostics: [] } : {};
    const event = (delta: object, finish_reason: string | null) => `data: ${JSON.stringify({
      id: "fixture", model: "scripted", object: "chat.completion.chunk", created: 1, choices: [{ index: 0, delta, finish_reason }]
    })}\n\n`;
    res.writeHead(200, { "content-type": "text/event-stream" }).end(event({ role: "assistant", tool_calls: [
      { index: 0, id: "t" + results.length, type: "function", function: { name, arguments: JSON.stringify(args) } }
    ] }, null) + event({}, "tool_calls") + "data: [DONE]\n\n");
  });
  transport.listen(0, "127.0.0.1"); await once(transport, "listening");
  const previous = process.env.PI_CODING_AGENT_DIR, agentDir = join(watch.root, "pi");
  mkdirSync(agentDir);
  process.env.PI_CODING_AGENT_DIR = agentDir;
  writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "proof", defaultModel: "scripted" }));
  writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { proof: { api: "openai-completions",
    baseUrl: `http://127.0.0.1:${(transport.address() as { port: number }).port}/v1`, apiKey: "localhost-test",
    models: [{ id: "scripted", name: "scripted", reasoning: false, input: ["text"], contextWindow: 8192, maxTokens: 512 }] } } }));
  const start = () => startWorker(join(watch.root, "worker.sqlite"), 0, [], false);
  let worker = await start();
  t.after(async () => {
    await worker.close(); transport.close(); await once(transport, "close");
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = previous;
    watch.close(); skill.close();
  });
  const api = async (path: string, method = "GET", data?: object, status = 200) => {
    const response = await fetch(worker.url + "/v1/" + path, { method,
      ...(data && { headers: { "content-type": "application/json" }, body: JSON.stringify(data) }) });
    const v = await response.json(); assert.equal(response.status, status, JSON.stringify(v)); return v;
  };
  const poll = () => api("repositories", "POST", { directory: watch.directory });
  const { id: repo } = await poll();
  const install = { id: "manual", source: skill.directory, entry: "SKILL.md" };
  const put = (c: typeof config) => api(`skill-checks/${repo}/review`, "PUT", c);
  const run = async () => {
    const { id } = await api("check-runs", "POST", { repo, check: "review" }, 201);
    return api("check-runs/" + id);
  };
  const state = async (): Promise<ListWatches200Item> => (await api("watches")).find((w: ListWatches200Item) => w.repo === repo);
  const settleOnline = async (after?: string) => {
    for (let i = 0; i < 50; i++) {
      await poll();
      const job = (await state()).current.find(c => c.checkId === "review");
      if (job?.status === "completed" && job.lastRun !== after) return;
    }
    assert.fail("Online control did not settle");
  };
  const detached = join(watch.root, "disconnected");
  const offline = async () => {
    renameSync(watch.directory, detached);
    // Install a short poll interval using the Settings API, and observe a real failed refresh.
    await api("settings", "PATCH", { gitPollSeconds: 1 });
    for (let i = 0; i < 500 && !(await state()).diagnostic; i++) await delay(10);
    const saved = await state();
    assert.match(saved.diagnostic ?? "", /fetch/);
    assert.equal(saved.head, revision); assert.equal(saved.branch, "main");
  };
  await api("skills", "POST", { ...install, ref: skill.revision });
  await put(config); await settleOnline();
  const original = await run();
  assert.equal(original.status, "completed");
  assert.equal(original.skill.pin, skill.revision);
  assert.deepEqual(original.examined.map((x: {path: string}) => x.path).sort(), ["README.md", "docs/setup.md"]);
  return { api, repo, state, run, put, poll, settleOnline, offline, original, watch, skill, revision, install, lists,
    restore: () => renameSync(detached, watch.directory),
    restart: async () => { await worker.close(); worker = await start(); },
    disable: () => exec(process.execPath, ["apps/cli/main.mjs", "disable-skill-check", "--repo", repo, "--check", "review"],
      { env: { ...process.env, CRAWLER_PORT: new URL(worker.url).port } }) };
}

test("offline: disabling via the CLI deactivates the retained check, keeping its old receipt", async t => {
  const f = await setup(t); await f.offline();
  const count = f.lists.length;
  await f.disable();
  const result = await f.run();
  assert.equal(result.checkVersion, "unavailable", "explicit run dispatched a disabled check");
  assert.deepEqual(result.diagnostics, ["Check unavailable"]);
  assert.equal((await f.state()).current.length, 0);
  assert.deepEqual(await f.api("check-runs/" + f.original.id), f.original);
  assert.equal(f.lists.length, count);
  await f.restart();
  assert.equal((await f.run()).checkVersion, "unavailable");
  assert.equal((await f.state()).current.length, 0);
});

test("offline: narrowing scope immediately checks only the retained allowed file", async t => {
  const f = await setup(t); await f.offline();
  const count = f.lists.length, narrow = { ...config, include: ["docs/*.md"] };
  await f.put(narrow);
  const r = await f.run();
  assert.deepEqual(r.skill.include, narrow.include, "explicit run used the previous scope");
  assert.deepEqual(r.examined.map((x: {path: string}) => x.path), ["docs/setup.md"]);
  assert.deepEqual(f.lists.slice(count), [["docs/setup.md"]]);
  assert.equal(r.revision, f.revision);
  assert.equal((await f.state()).current[0].lastRun, r.id);
  assert.deepEqual(await f.api("check-runs/" + f.original.id), f.original);
});

test("offline: a retained pin becomes effective and reuses the recorded run", async t => {
  const f = await setup(t);
  const next = commitFile(f.skill.directory, "SKILL.md", "# Review manual\nCheck the setup guide.\n");
  await f.api("skills", "POST", { ...f.install, ref: next, previousPin: f.skill.revision });
  await f.settleOnline(f.original.id);
  const second = await f.run(); assert.equal(second.skill.pin, next);
  await f.offline(); renameSync(f.skill.directory, join(f.skill.root, "disconnected"));
  const count = f.lists.length;
  await f.api("skills", "POST", { ...f.install, ref: f.skill.revision, previousPin: next });
  const r = await f.run();
  assert.equal(r.skill.pin, f.skill.revision, "explicit run used the superseded pin");
  assert.equal(r.id, f.original.id);
  assert.deepEqual(await f.api("check-runs/" + second.id), second);
  assert.equal((await f.state()).current[0].attempts, 1);
  assert.equal(f.lists.length, count);
});

test("offline: first explicit request after restart uses the saved effective check", async t => {
  const f = await setup(t);
  await f.put({ ...config, include: ["docs/*.md"] }); await f.settleOnline(f.original.id);
  const narrowed = await f.run(); await f.offline();
  const count = f.lists.length;
  await f.restart();
  const r = await f.run();
  assert.equal(r.checkVersion, narrowed.checkVersion, "cold worker did not load the saved configuration");
  assert.equal(r.id, narrowed.id);
  assert.equal(f.lists.length, count);
});

test("control: a new advertised HEAD advances the watch without rewriting its prior receipt", async t => {
  const f = await setup(t); await f.offline(); f.restore();
  const next = commitFile(f.watch.directory, "README.md", "# Manual\nFollow the revised setup guide.\n");
  await f.poll();
  const state = await f.state(); assert.equal(state.head, next); assert.equal(state.diagnostic, null);
  const r = await f.run();
  assert.equal(r.revision, next); assert.notEqual(r.id, f.original.id);
  assert.deepEqual(await f.api("check-runs/" + f.original.id), f.original);
});

test("control: an unavailable new watch cannot invent a first snapshot or accept activation", async t => {
  const f = await setup(t);
  const { id } = await f.api("watches", "POST", { source: join(f.watch.root, "not-yet-created") });
  const response = await f.api(`skill-checks/${id}/review`, "PUT", config, 400);
  assert.match(response.error, /first Git snapshot/);
  const watch = (await f.api("watches")).find((w: ListWatches200Item) => w.repo === id);
  assert.equal(watch.head, null); assert.deepEqual(watch.current, []);
});
