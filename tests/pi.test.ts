import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { piCheck } from "../packages/agent/inspect.ts";
import { openStore } from "../packages/core/store.ts";
import { Monitor } from "../packages/core/monitor.ts";
import { prepareFixture } from "../evals/fixture.ts";
import { git } from "../packages/git/snapshot.ts";

test("configured Pi model uses pinned source tools; actual transport stays silent after changes drain", async t => {
  const trial = prepareFixture("evals/cases/fee-policy/snapshot");
  const agentDir = join(trial.root, "pi");
  mkdirSync(agentDir);
  const requests: { model: string; tools: string[]; hadToolResult: boolean }[] = [];
  const transport = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = JSON.parse(Buffer.concat(chunks).toString());
    const hadToolResult = request.messages.some((m: { role: string }) => m.role === "tool");
    requests.push({ model: request.model, tools: (request.tools ?? []).map((t: { function: { name: string } }) => t.function.name), hadToolResult });
    const final = hadToolResult ? { content: JSON.stringify({ findings: [], diagnostics: ["Scripted transport proof only"],
      interpretations: [{ feature: "pricing.ts#fee", text: "Workflow receipt for the fee body",
        evidence: [{ role: "implementation", path: "pricing.ts", start: 3, end: 3 }] }] }) } :
      { tool_calls: [{ index: 0, id: "read1", type: "function", function: { name: "read_source", arguments: '{"path":"pricing.ts"}' } }] };
    const chunk = (delta: unknown, finish_reason: string | null) => `data: ${JSON.stringify({ id: "cmpl-demo", object: "chat.completion.chunk",
      created: 1, model: request.model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
    res.writeHead(200, { "content-type": "text/event-stream" }).end(chunk({ role: "assistant", ...final }, null) +
      chunk({}, hadToolResult ? "stop" : "tool_calls") + "data: [DONE]\n\n");
  });
  transport.listen(0, "127.0.0.1"); await once(transport, "listening");
  const settings = JSON.stringify({ defaultProvider: "local-proof", defaultModel: "workflow-only" });
  writeFileSync(join(agentDir, "settings.json"), settings);
  writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { "local-proof": {
    baseUrl: `http://127.0.0.1:${(transport.address() as { port: number }).port}/v1`, api: "openai-completions",
    apiKey: "test-local-only", models: [{ id: "workflow-only", name: "Workflow test", reasoning: false,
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
    const map = JSON.parse(String(db.prepare("SELECT payload FROM memory WHERE repo=? AND revision=?").get(repo, trial.revision)?.payload));
    assert.ok(map.explanations.some((e: { basis: string }) => e.basis === "pi"));
    assert.ok(requests.every(r => r.model === "workflow-only"));
    assert.deepEqual(requests[0].tools.sort(), ["list_sources", "read_source", "relationships"]);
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
  } finally {
    t.mock.timers.reset(); await monitor.close(); db.close();
    transport.close(); await once(transport, "close"); trial.close();
  }
});
