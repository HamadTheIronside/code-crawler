import assert from "node:assert/strict";
import test from "node:test";
import type { AgentTurn, CheckRun } from "../packages/protocol/client.ts";
import { usageReader, validUsageDate } from "../packages/core/usage.ts";
import { openStore } from "../packages/core/store.ts";

test("usage counts saved attempts once, keeps historical unknowns, and scopes dates and model profiles", () => {
  const db = openStore(":memory:");
  try {
    const add = (id: string, fields: Partial<CheckRun>) => {
      const run = { id, repo: "a", check: "pi-review", checkVersion: "1", revision: "commit", status: "completed", ...fields };
      db.prepare("INSERT INTO runs VALUES (?,?,?)").run(id, run.repo, JSON.stringify(run));
    };
    for (const repo of ["a", "b"]) db.prepare("INSERT INTO repositories VALUES (?,?)").run(repo, repo);
    const known: AgentTurn = { provider: "first", model: "runtime", responseModel: null, requestedEffort: "high", effort: null, tokens: 9 };
    const second: AgentTurn = { ...known, responseModel: "provider-version", effort: "medium", tokens: 0,
      input: 0, output: 0, cacheRead: 0, cacheWrite: 0, providerCostUsd: 0 };
    const failedBeforeResponse: AgentTurn = { ...known, provider: null, model: null, tokens: null };
    // The failed attempt and subsequent retry cover the same input. A jobs
    // summary can point only to the last run; the earlier consumption still counts.
    add("old", { status: "incomplete", agent: { runtime: "pi", turns: [known] } });
    add("retry", { startedAt: Date.parse("2026-03-02T00:00Z"), elapsedMs: 125,
      agent: { runtime: "pi", turns: [second, { ...second, tokens: null, input: undefined, providerCostUsd: undefined }], requests: 3 } });
    add("no-trace", { checkVersion: "2", status: "incomplete", executionFailed: true });
    add("no-turn", { checkVersion: "3", status: "incomplete", startedAt: Date.parse("2026-03-02T23:59:59.999Z"),
      agent: { runtime: "pi", turns: [failedBeforeResponse] } });
    add("worker", { check: "package-releases" });
    add("elsewhere", { repo: "b", agent: { runtime: "pi", turns: [{ ...known, tokens: 9999 }] } });
    const read = usageReader(db, "/nonexistent-usage-test-state");
    const all = read("a", null, null);
    assert.deepEqual(all.pi, { attempts: 4, completed: 1, failed: 1, incomplete: 2, elapsedMs: { observed: 1, value: 125 } });
    assert.equal(all.investigations, 3);
    assert.equal(all.worker.attempts, 1);
    assert.deepEqual(all.worker.elapsedMs, { observed: 0, value: null });
    assert.deepEqual(all.turns, { observed: 3, value: 3 });
    assert.deepEqual(all.requests, { observed: 1, value: 3 });
    assert.deepEqual(all.tokens.total, { observed: 2, value: 9 });
    assert.deepEqual(all.tokens.input, { observed: 1, value: 0 });
    assert.deepEqual(all.providerCostUsd, { observed: 1, value: 0 });
    assert.deepEqual(all.profiles.map(p => [p.responseModel, p.effort, p.turns]), [["provider-version", "medium", 2], [null, null, 1]]);
    assert.equal(all.undated, 3);
    const day = read("a", "2026-03-02", "2026-03-02");
    assert.equal(day.undated, 3);
    assert.equal(day.pi.attempts, 2);
    assert.deepEqual(day.tokens.total, { observed: 1, value: 0 });
    assert.equal(day.worker.attempts, 0);
    assert.equal(read("a", "2026-03-03", null).pi.attempts, 0);
    assert.equal(read("a", null, "2026-03-01").pi.attempts, 0);
    assert.equal(read("b", null, null).tokens.total.value, 9999);
    assert.equal(read("b", null, null).providerCostUsd, undefined);
  } finally { db.close(); }
});

test("usage filters require real inclusive UTC dates", () => {
  for (const date of ["2024-02-29", "2026-12-02", null]) assert.ok(validUsageDate(date));
  for (const date of ["2026-02-29", "2026-2-1", "2026-12-02T00:00Z", "today", ""]) assert.ok(!validUsageDate(date));
});
