import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prepareFixture } from "../evals/fixture.ts";
import { git, snapshot } from "../packages/git/snapshot.ts";
import { privateChecks } from "../packages/checks/private/loader.ts";
import { openStore } from "../packages/core/store.ts";
import { startWorker } from "../apps/worker/service.ts";
import { inspection } from "../packages/agent/report.ts";

test("moving an unchanged passage or renaming the model's key preserves the skill finding identity", () => {
  const path = "README.md";
  function key(text: string, start: number, proposed: string) {
    const snapshot = { revision: "pinned", files: () => [path], read: () => text };
    const report = { findings: [{ key: proposed, tags: [], summary: "DPM has no expansion",
      claim: { kind: "acronym", subject: { path, symbol: "Meters" } },
      evidence: [{ path, role: "use", start, end: start }] }], diagnostics: [] };
    return inspection(report, snapshot, new Set([path]), "glossary").findings[0].key;
  }
  const first = key("Set the DPM.\n", 1, "original");
  assert.equal(first, key("Intro.\nSet the DPM.\n", 2, "completely-different"));
  assert.notEqual(first, key("Set the DPM.\nSet the DPM.\n", 2, "original"));
});

test("operator-local skills are selected per watch; edits change identity and committed symlinks are not skills", async () => {
  const trial = prepareFixture("evals/skills/acronym");
  try {
    const file = join(trial.directory, "SKILL.md");
    const local = { skill: "installed:house", task: "Review the guide", include: ["absent.md"] };
    writeFileSync(join(trial.root, "checks.json"), JSON.stringify({ skills: { house: file },
      watches: { selected: { checks: { house: local } } } }));
    git(trial.directory, ["update-index", "--add", "--cacheinfo", `120000,${git(trial.directory, ["rev-parse", "HEAD:SKILL.md"]).trim()},alias/SKILL.md`]);
    git(trial.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Commit a symbolic link"]);
    const tree = snapshot(trial.directory, git(trial.directory, ["rev-parse", "HEAD"]).trim());
    const load = (repo: string, checks?: Record<string, unknown>) => privateChecks(trial.root, tree, trial.directory,
      new Set(), new AbortController().signal, repo, true, { checks });
    assert.deepEqual(await load("other"), []);
    const [first] = await load("selected");
    assert.equal((await first.inspect(tree)).eligibleFiles, 0);
    writeFileSync(file, "# Different private instructions");
    const [second] = await load("selected");
    assert.notEqual(first.version, second.version);
    const [invalid] = await load("other", { unsafe: { ...local, skill: "./alias/SKILL.md" } });
    assert.equal((await invalid.inspect(tree)).status, "incomplete");
    const [duplicate] = await load("selected", { house: local });
    assert.match((await duplicate.inspect(tree)).diagnostics.join(" "), /Conflicting/);
  } finally { trial.close(); }
});

test("pinned skill updates, scoped Pi tools, retry and idle replay through the worker", async t => {
  const trial = prepareFixture("evals/skills/acronym");
  const gitSkill = prepareFixture("evals/skills/acronym");
  const agentDir = join(trial.root, "pi");
  mkdirSync(agentDir);
  const earlier = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  const requests: string[] = [], scopes: string[][] = [], errors: string[] = [], exposed: string[][] = [];
  const outbound: { model: string; effort: string }[] = [];
  let partial = true;
  const transport = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = JSON.parse(Buffer.concat(chunks).toString());
    const results = request.messages.filter((m: { role: string }) => m.role === "tool");
    const history = JSON.stringify(request.messages);
    requests.push(history);
    outbound.push({ model: request.model, effort: request.reasoning_effort });
    exposed.push(request.tools.map((tool: { function: { name: string } }) => tool.function.name).sort());
    if (results.length === 1) scopes.push(JSON.parse(results[0].content));
    if (results.length === 2) errors.push(results[1].content);
    const calls: [string, object][] = [["list_sources", {}], ["read_source", { path: "hidden.md" }],
      ["read_source", { path: "README.md" }]];
    if (!partial) calls.push(["read_source", { path: "docs/setup.md" }]);
    calls.push(["submit_review", { findings: [{ key: "missing-dpm", summary: "DPM lacks an expansion.", tags: ["acronym"],
      claim: { kind: "unexplained-acronym", subject: { path: "README.md", symbol: "Meter installation" } },
      evidence: [{ path: "README.md", role: "first-use", start: 3, end: 3 }] }], diagnostics: [] }]);
    const [name, args] = calls[results.length] ?? calls.at(-1)!;
    const chunk = (delta: object, finish_reason: string | null) => `data: ${JSON.stringify({
      id: "test", object: "chat.completion.chunk", created: 1, model: request.model, choices: [{ index: 0, delta, finish_reason }]
    })}\n\n`;
    res.writeHead(200, { "content-type": "text/event-stream" }).end(chunk({ role: "assistant", tool_calls: [
      { index: 0, id: "t" + results.length, type: "function", function: { name, arguments: JSON.stringify(args) } }
    ] }, null) + chunk({}, "tool_calls") + "data: [DONE]\n\n");
  });
  transport.listen(0, "127.0.0.1"); await once(transport, "listening");
  const settings = JSON.stringify({ defaultProvider: "proof", defaultModel: "scripted",
    defaultThinkingLevel: "low", modelThinkingLevels: { "proof/scripted": "high" } });
  writeFileSync(join(agentDir, "settings.json"), settings);
  writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { proof: { api: "openai-completions",
    baseUrl: `http://127.0.0.1:${(transport.address() as { port: number }).port}/v1`, apiKey: "localhost-test",
    models: [{ id: "scripted", name: "scripted", reasoning: true, compat: { supportsReasoningEffort: true },
      input: ["text"], contextWindow: 8192, maxTokens: 512 }] } } }));
  const commit = (dir: string) => {
    git(dir, ["add", "."]); git(dir, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Update"]);
  };
  mkdirSync(join(trial.directory, "docs"));
  writeFileSync(join(trial.directory, "docs/setup.md"), "Turn the meter on.");
  writeFileSync(join(trial.directory, "hidden.md"), "sentinel-must-not-be-delivered");
  commit(trial.directory);
  const dbPath = join(trial.root, "worker.sqlite");
  let worker = await startWorker(dbPath, 0, [], false);
  t.after(async () => {
    await worker.close(); transport.close(); await once(transport, "close");
    if (earlier === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = earlier;
    trial.close(); gitSkill.close();
  });
  const api = async (path: string, method = "GET", data?: object, status = 200) => {
    const res = await fetch(worker.url + "/v1/" + path, { method,
      ...(data ? { headers: { "content-type": "application/json" }, body: JSON.stringify(data) } : {}) });
    const value = await res.json();
    assert.equal(res.status, status, JSON.stringify(value)); return value;
  };
  const poll = () => api("repositories", "POST", { directory: trial.directory });
  const { id: repo } = await poll();
  const install = { id: "glossary", source: gitSkill.directory, entry: "SKILL.md", ref: "HEAD" };
  const first = await api("skills", "POST", install);
  assert.equal(first.pin, gitSkill.revision);
  await poll();
  assert.ok(!(await api("watches"))[0].current.some((c: { checkId: string }) => c.checkId === "glossary"));
  const config = { skill: "installed:glossary", task: "Check meter terminology", include: ["**/*.md"], exclude: ["SKILL.md", "hidden.md"] };
  const route = `skill-checks/${repo}/glossary`;
  const preview = (value: object) => api(`skill-validation/${repo}/glossary`, "POST", value);
  assert.equal((await preview(config)).eligibleFiles, 2);
  await api(`skill-validation/${repo}/glossary`, "POST", { ...config, skill: "./../SKILL.md" }, 400);
  assert.equal(requests.length, 0);
  await api(route, "PUT", config);
  await poll();
  const current = async (id: string) => {
    const job = (await api("watches"))[0].current.find((c: { checkId: string }) => c.checkId === id);
    return api("check-runs/" + job.lastRun);
  };
  const original = await current("glossary");
  assert.equal(original.status, "incomplete", JSON.stringify(original));
  assert.equal(original.revision, git(trial.directory, ["rev-parse", "HEAD"]).trim());
  assert.match(original.diagnostics.join(" "), /Read 1 of 2/);
  assert.equal(original.eligibleFiles, 2);
  assert.equal(original.skill.pin, first.pin);
  assert.deepEqual(original.examined.map((e: { path: string }) => e.path), ["README.md"]);
  const citation = { path: "README.md", role: "first-use", start: 3, end: 3,
    excerpt: "Set the DPM to 12 before closing the valve.", revision: original.revision };
  const partialFindings = await api("findings?run=" + original.id);
  assert.deepEqual(partialFindings.map((f: { evidence: unknown }) => f.evidence), [[citation]]);
  const before = requests.length;
  await poll(); assert.equal(requests.length, before);
  partial = false;
  const retry = () => api("check-runs", "POST", { repo, check: "glossary" }, 201);
  const [a, b] = await Promise.all([retry(), retry()]);
  assert.deepEqual(a, b); assert.notEqual(a.id, original.id);
  const recovered = await current("glossary");
  assert.equal(recovered.status, "completed");
  const findings = await api("findings?run=" + a.id);
  assert.match(findings[0].key, /^glossary:[0-9a-f]{64}$/);
  assert.deepEqual(findings.map((f: { evidence: unknown }) => f.evidence), [[citation]]);
  assert.deepEqual(recovered.examined.map((e: { path: string }) => e.path).sort(), ["README.md", "docs/setup.md"]);
  assert.deepEqual([recovered.skill.model, recovered.skill.effort], ["proof/scripted", "high"]);
  const settled = requests.length;
  await api(`skill-checks/${repo}/nothing`, "PUT", { ...config, include: ["absent/**"] }); await poll();
  const nothing = await current("nothing");
  assert.equal(nothing.eligibleFiles, 0); assert.equal(nothing.agent.requests, 0);
  assert.equal(requests.length, settled);
  await api(`skill-checks/${repo}/second`, "PUT", config); await poll();
  const second = await current("second");
  assert.notEqual(second.agent.attemptKey, recovered.agent.attemptKey);
  const usage = await api("usage?repo=" + repo); assert.equal(usage.pi.attempts, 4);
  const count = requests.length;
  await worker.close();
  const db = openStore(dbPath);
  db.prepare("UPDATE jobs SET status='running',lastRun=NULL WHERE lastRun=?").run(second.id); db.close();
  worker = await startWorker(dbPath, 0, [], false); await poll();
  assert.equal((await current("second")).id, second.id);
  assert.equal(requests.length, count);
  writeFileSync(join(gitSkill.directory, "SKILL.md"), "# Glossary review\nFlag undefined abbreviations in the guide.");
  writeFileSync(join(gitSkill.directory, "LICENSE.txt"), "Fixture license.");
  commit(gitSkill.directory);
  await poll(); assert.equal(requests.length, count, "moving upstream HEAD does not update the installed skill");
  const next = await api("skills", "POST", { ...install, previousPin: first.pin }); await poll();
  assert.notEqual(next.pin, first.pin);
  assert.deepEqual(next.licenseFiles, ["LICENSE.txt"]);
  assert.notEqual((await current("glossary")).checkVersion, recovered.checkVersion);
  assert.ok(requests.at(-1)!.includes("Flag undefined abbreviations"));
  await api("skills", "POST", { ...install, previousPin: first.pin }, 400);
  const updated = requests.length;
  renameSync(gitSkill.directory, join(gitSkill.root, "offline-upstream"));
  await api("skills", "POST", { ...install, previousPin: next.pin, ref: first.pin }); await poll();
  assert.equal((await current("glossary")).id, recovered.id); assert.equal(requests.length, updated);
  const [restored] = await api("skills");
  assert.equal(restored.pin, first.pin);
  assert.deepEqual(restored.versions.sort(), [first.pin, next.pin].sort());
  assert.deepEqual(restored.licenseFiles, []);
  const updatedTask = "Look for unexplained meter abbreviations.";
  await api(route, "PUT", { ...config, task: updatedTask }); await poll();
  const retasked = await current("glossary");
  assert.equal(retasked.revision, recovered.revision);
  assert.notEqual(retasked.checkVersion, recovered.checkVersion);
  assert.ok(requests.at(-1)!.includes(updatedTask));
  await api(route, "PUT", { ...config, task: updatedTask, include: ["absent.md"] }); await poll();
  const narrowed = await current("glossary");
  assert.notEqual(narrowed.checkVersion, retasked.checkVersion);
  assert.equal(narrowed.eligibleFiles, 0);
  await api(route, "DELETE"); await poll();
  assert.ok(!(await api("watches"))[0].current.some((c: { checkId: string }) => c.checkId === "glossary"));
  assert.equal((await api("findings?run=" + recovered.id)).length, 1);
  assert.ok(scopes.every(paths => paths.sort().join(",") === "README.md,docs/setup.md"));
  assert.ok(errors.every(error => error.includes("Source unavailable")));
  assert.ok(exposed.every(tools => tools.join(",") === "list_sources,read_source,submit_review"));
  assert.ok(requests.every(r => !r.includes("sentinel-must-not-be-delivered")));
  assert.ok(requests[0].includes("Do not guess its expansion"));
  assert.ok(requests[0].includes(config.task));
  assert.ok(outbound.every(r => r.model === "scripted" && r.effort === "high"));
  assert.equal(readFileSync(join(agentDir, "settings.json"), "utf8"), settings);
});
