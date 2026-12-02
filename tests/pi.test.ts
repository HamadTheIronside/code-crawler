import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { piCheck } from "../packages/agent/inspect.ts";
import { legacyUsage } from "../packages/agent/legacy-usage.ts";
import { strictReport } from "../packages/agent/report.ts";
import { openStore } from "../packages/core/store.ts";
import { Monitor } from "../packages/core/monitor.ts";
import { startWorker } from "../apps/worker/service.ts";
import { readHistory } from "../evals/history.ts";
import { prepareFixture } from "../evals/fixture.ts";
import { git, snapshot } from "../packages/git/snapshot.ts";

test("Pi submission requests the actual comparison when a stale-comment finding contains only a classification", () => {
  const claim = { kind: "stale-comment", subject: { path: "f.ts", symbol: "cost" } };
  const submit = (facts: object) => strictReport({ findings: [{ key: "comment", tags: [], summary: "The rate is stale.",
    claim: { ...claim, ...facts }, evidence: [{ role: "documentation", path: "f.ts", start: 1, end: 1 }] }], diagnostics: [] });
  assert.throws(() => submit({}), /documented.*example/);
  const rate = { documented: { unit: "percent", value: 3 } };
  assert.throws(() => submit(rate), /example/);
  assert.throws(() => submit({ ...rate, example: { input: 400, implementedResult: 100 } }), /documentedResult/);
  const facts = { ...rate, example: { input: 400, documentedResult: 12, implementedResult: 100 } };
  assert.deepEqual(submit(facts).findings[0].claim, { ...claim, ...facts });
  assert.doesNotThrow(() => submit({ promised: "returns a copy", actual: "mutates the argument" }));
});

test("configured Pi model uses pinned source tools; actual transport stays silent after changes drain", async t => {
  const trial = prepareFixture("evals/cases/fee-policy/snapshot");
  const agentDir = join(trial.root, "pi");
  mkdirSync(agentDir);
  const requests: { model: string; tools: string[]; hadToolResult: boolean; reasoning: string }[] = [];
  let scenario = "valid";
  const feedback: string[] = [];
  const review = { findings: [], diagnostics: ["Scripted transport proof only"],
    interpretations: [{ feature: "pricing.ts#fee", text: "Workflow receipt for the fee body",
      evidence: [{ role: "implementation", path: "pricing.ts", start: 3, end: 3 }] }] };
  const transport = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = JSON.parse(Buffer.concat(chunks).toString());
    const hadToolResult = request.messages.some((m: { role: string }) => m.role === "tool");
    requests.push({ model: request.model, tools: (request.tools ?? []).map((t: { function: { name: string } }) => t.function.name),
      hadToolResult, reasoning: request.reasoning_effort });
    const results = request.messages.filter((m: { role: string }) => m.role === "tool");
    const call = (name: string, args: unknown) => ({ tool_calls: [{ index: 0, id: `tool${results.length}`, type: "function",
      function: { name, arguments: JSON.stringify(args) } }] });
    const finding = { key: "test-key", summary: "Transport-only claim", tags: ["test"], claim: {
      kind: "transport", subject: { path: "pricing.ts", symbol: "fee" }, observed: { nested: 500 } },
      evidence: review.interpretations[0].evidence };
    let report: unknown = review;
    if (scenario === "repair") {
      const { tags, ...rest } = finding;
      const evidence = finding.evidence[0];
      report = [
        { ...review, findings: [{ ...rest, stringTags: tags }] },
        { ...review, diagnostics: [{ question: "context?" }] },
        { ...review, findings: [{ ...finding, evidence: [{ ...evidence, start: "3" }] }] },
        { ...review, findings: [{ ...finding, evidence: [{ ...evidence, path: "pricing.test.ts" }] }] },
        { ...review, findings: [{ ...finding, evidence: [{ ...evidence, end: 99 }] }] },
        { ...review, findings: [finding] },
      ][results.length - 1];
      if (results.length > 1) feedback.push(JSON.stringify(results.at(-1).content));
    }
    const final = !hadToolResult ? call("read_source", { path: "pricing.ts" }) :
      scenario === "progress" && results.length === 6 ? call("read_source", { path: "pricing.test.ts" }) :
      scenario === "progress" && results.length < 12 ? call("relationships", {}) :
      scenario === "prose" ? { content: JSON.stringify(review) + "`" } :
      call("submit_review", scenario === "loop" ? { ...review, diagnostics: [{}] } : report);
    const chunk = (delta: unknown, finish_reason: string | null) => `data: ${JSON.stringify({ id: "cmpl-demo", object: "chat.completion.chunk",
      created: 1, model: request.model, choices: [{ index: 0, delta, finish_reason }],
      ...(scenario === "metered" && finish_reason ? { usage: { prompt_tokens: hadToolResult ? 2 : 0, completion_tokens: hadToolResult ? 3 : 0 } } : {})
    })}\n\n`;
    res.writeHead(200, { "content-type": "text/event-stream" }).end(chunk({ role: "assistant", ...final }, null) +
      chunk({}, "tool_calls" in final ? "tool_calls" : "stop") + "data: [DONE]\n\n");
  });
  transport.listen(0, "127.0.0.1"); await once(transport, "listening");
  const settings = JSON.stringify({ defaultProvider: "local-proof", defaultModel: "workflow-only",
    defaultThinkingLevel: "low", modelThinkingLevels: { "local-proof/workflow-only": "high" } });
  writeFileSync(join(agentDir, "settings.json"), settings);
  writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { "local-proof": {
    baseUrl: `http://127.0.0.1:${(transport.address() as { port: number }).port}/v1`, api: "openai-completions",
    apiKey: "test-local-only", models: [{ id: "workflow-only", name: "Workflow test", reasoning: true, compat: { supportsReasoningEffort: true },
      input: ["text"], contextWindow: 8192, maxTokens: 512 }] } } }));
  const db = openStore(join(trial.root, "worker.sqlite"));
  const check = await piCheck(trial.root, agentDir);
  let monitor = new Monitor(db, trial.root, [check], false);
  const repo = monitor.register(trial.directory);
  try {
    await monitor.poll(repo);
    const row = () => monitor.list()[0].current[0];
    const record = () => JSON.parse(String(db.prepare("SELECT record FROM runs WHERE id=?").get(row().lastRun)!.record));
    assert.equal(row().status, "completed", JSON.stringify(record()));
    assert.deepEqual(record().examined.map((e: { path: string }) => e.path), ["pricing.ts"]);
    assert.equal(requests.length, 2);
    // A legacy receipt carries the ordered trace, but not the durable key.
    // Recover a date from the matching terminal input only, never from mtime.
    const historical = record();
    delete historical.startedAt;
    delete historical.agent.attemptKey;
    const legacy = legacyUsage(trial.root, historical);
    assert.ok(legacy?.startedAt);
    assert.equal(legacy?.turns[0].tokens, null);
    historical.agent.turns[0].model = "different-model";
    assert.equal(legacyUsage(trial.root, historical), undefined);
    const map = JSON.parse(String(db.prepare("SELECT payload FROM memory WHERE repo=? AND revision=?").get(repo, trial.revision)?.payload));
    assert.ok(map.explanations.some((e: { basis: string }) => e.basis === "pi"));
    assert.ok(requests.every(r => r.model === "workflow-only" && r.reasoning === "high"));
    assert.deepEqual(requests[0].tools.sort(), ["list_sources", "read_source", "relationships", "submit_review"]);
    writeFileSync(join(trial.directory, "README.md"), "A new input");
    git(trial.directory, ["add", "README.md"]);
    git(trial.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "New input"]);
    await monitor.poll(repo);
    assert.equal(requests.length, 4);
    // Re-open the durable investigation, as if its answer had not yet reached the job store.
    const committed = row().lastRun;
    db.prepare("UPDATE jobs SET status='running',lastRun=NULL WHERE lastRun=?").run(committed);
    await monitor.close();
    monitor = new Monitor(db, trial.root, [await piCheck(trial.root, agentDir)], false);
    await monitor.poll(repo);
    assert.equal(row().status, "completed");
    assert.equal(row().lastRun, committed, "recovering the same durable Pi submission reuses its receipt");
    assert.deepEqual(record().examined.map((e: { path: string }) => e.path), ["pricing.ts"]);
    assert.equal(requests.length, 4);
    t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.now() });
    monitor.settingsChanged();
    for (let i = 0; i < 3; i++) {
      t.mock.timers.tick(60 * 60 * 1000);
      await monitor.poll(repo);
    }
    assert.equal(requests.length, 4);
    assert.equal(readFileSync(join(agentDir, "settings.json"), "utf8"), settings);
    console.log(JSON.stringify({ model: requests[0].model, initialRequests: 2, changedRequests: 2, reopenRequests: 0, idleHours: 3, idleRequests: 0 }));
    t.mock.timers.reset();
    const investigate = (name: string) => {
      scenario = name;
      return check.inspect(snapshot(trial.directory, trial.revision), { repo: name });
    };
    const repaired = await investigate("repair");
    assert.equal(repaired.status, "completed", JSON.stringify(repaired));
    assert.deepEqual(feedback.map((s, i) => [/tags/, /diagnostics/, /start/, /pricing.test.ts/, /99/][i].test(s)), Array(5).fill(true));
    assert.equal(repaired.findings.length, 1);
    assert.ok(repaired.agent?.turns.every(t => t.requestedEffort === "high" && t.tokens === null));
    assert.deepEqual(repaired.findings[0].claim.observed, { nested: 500 });
    assert.deepEqual(repaired.findings[0].evidence, [{ role: "implementation", path: "pricing.ts", start: 3, end: 3,
      revision: trial.revision, excerpt: "  return 500;" }]);
    for (const name of ["prose", "loop"]) {
      const failed = await investigate(name);
      assert.equal(failed.status, "incomplete");
      assert.deepEqual(failed.findings, []);
      assert.deepEqual(failed.examined.map(e => e.path), ["pricing.ts"]);
      assert.match(failed.diagnostics.join(" "), name === "prose" ? /submit_review/ : /turn_limit/);
    }
    const progressing = await investigate("progress");
    assert.equal(progressing.status, "completed", JSON.stringify(progressing));
    assert.deepEqual(progressing.examined.map(e => e.path), ["pricing.ts", "pricing.test.ts"]);
    // Even an always-invalid provider must eventually go idle at an unchanged SHA.
    scenario = "prose";
    git(trial.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--allow-empty", "-m", "New input"]);
    await monitor.poll(repo);
    const lastFailure = row().lastRun, afterRetry = requests.length;
    assert.ok(lastFailure, "the failed attempt must have a saved receipt before retrying");
    await monitor.poll(repo);
    await monitor.close();
    monitor = new Monitor(db, trial.root, [await piCheck(trial.root, agentDir)], false);
    await monitor.poll(repo);
    assert.equal(row().status, "incomplete");
    assert.equal(row().lastRun, lastFailure);
    assert.equal(requests.length, afterRetry);
    await monitor.close();
    const worker = await startWorker(join(trial.root, "worker.sqlite"), 0, [await piCheck(trial.root, agentDir)], false);
    try {
      const get = async (path: string) => (await fetch(worker.url + "/v1/" + path)).json();
      const retry = async () => {
        const res = await fetch(worker.url + "/v1/check-runs", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ repo, check: "pi-review" }) });
        assert.equal(res.status, 201);
        return (await res.json()).id;
      };
      scenario = "valid";
      const [id, simultaneous] = await Promise.all([retry(), retry()]);
      assert.equal(id, simultaneous);
      assert.notEqual(id, lastFailure);
      const corrected = await get("check-runs/" + id), original = await get("check-runs/" + lastFailure);
      assert.equal(original.status, "incomplete");
      assert.equal(corrected.status, "completed");
      assert.equal(corrected.revision, original.revision);
      assert.ok(legacyUsage(trial.root, corrected, lastFailure)?.startedAt, "retry ledger is keyed by its predecessor");
      assert.equal((await get("watches"))[0].current[0].lastRun, id);
      assert.equal(await retry(), id);
      assert.equal(requests.length, afterRetry + 2);
      const usage = await get("usage?repo=" + repo);
      assert.equal(usage.investigations, 3);
      assert.equal(usage.pi.attempts, 4);
      assert.equal(usage.turns.value, 8, "four saved attempts, two assistant responses each");
      assert.equal(usage.requests.value, null, "the trace does not meter HTTP transport");
      assert.equal(usage.tokens.total.value, null);
      assert.equal(usage.providerCostUsd, undefined);
      assert.equal(requests.length, afterRetry + 2, "reading usage does not request another model response");
      console.log(JSON.stringify({ revision: corrected.revision, incompleteRun: lastFailure, recoveredRun: id,
        unchangedPollAndRestartRequests: 0, concurrentRetryRequestsToModel: 2, completedRetryRequests: 0 }));
    } finally { await worker.close(); }
    // Exercise the named profile command with this scripted endpoint only. No live model or quality credit.
    const profiles = join(trial.root, "profiles.json");
    const chosen = { provider: "local-proof", model: "workflow-only", effort: "low", cases: ["fee-clean"] };
    writeFileSync(profiles, JSON.stringify({ profiles: { controlled: chosen, unsupported: { ...chosen, effort: "not-supported" } } }));
    scenario = "metered";
    for (const name of ["controlled", "unsupported"]) {
      const history = join(trial.root, name + ".jsonl");
      const before: number = requests.length;
      const run = promisify(execFile)(process.execPath, ["evals/run.ts", "--profiles", profiles, "--profile", name, "--out", history],
        { env: { ...process.env, PI_CODING_AGENT_DIR: agentDir, PI_OFFLINE: "1" } });
      if (name === "controlled") await run;
      else await assert.rejects(run, { code: 1 });
      const rows = readHistory(history);
      assert.equal(rows.length, 1);
      const r = rows[0];
      assert.equal(r.caseId, "fee-clean");
      assert.equal(r.profile?.name, name);
      assert.equal(r.run.check, "pi-review");
      assert.equal(r.run.agent?.runtime, "pi");
      assert.ok(r.run.agent!.elapsedMs! >= 0);
      if (name === "controlled") {
        assert.equal(requests.length, before + 2);
        assert.ok(requests.slice(before).every(request => request.reasoning === "low"));
        assert.equal(r.model, "local-proof/workflow-only");
        assert.deepEqual(r.run.agent!.turns.map(t => [t.requestedEffort, t.effort, t.tokens]), [["low", null, 0], ["low", null, 5]]);
        assert.deepEqual(r.run.agent!.turns.map(t => [t.input, t.output, t.providerCostUsd]), [[0, 0, undefined], [2, 3, undefined]]);
        assert.equal(r.score.incomplete, false);
      } else {
        assert.equal(requests.length, before);
        assert.equal(r.run.agent?.unsupportedEffort, "not-supported");
        assert.equal(r.score.incomplete, true);
      }
    }
  } finally {
    t.mock.timers.reset(); await monitor.close(); db.close();
    transport.close(); await once(transport, "close"); trial.close();
  }
});
