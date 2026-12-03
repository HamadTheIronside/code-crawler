// Export only comparison metrics and hashes. The original CLI/HTTP bodies,
// check output, source, runs, local paths and SQLite stores stay private.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const [inputs, beforeDir, afterDir] = process.argv.slice(2);
const digest = value => createHash("sha256").update(value).digest("hex");
const inputsBytes = readFileSync(join(inputs, "manifest.json"));
const manifest = JSON.parse(inputsBytes);
const read = dir => JSON.parse(readFileSync(join(dir, "results.json")));
const before = read(beforeDir), after = read(afterDir);
assert.equal(before.manifest, digest(inputsBytes));
assert.equal(after.manifest, before.manifest);
assert.equal(after.scorer, before.scorer);
assert.equal(after.rows.length, before.rows.length);
function measures(row) {
  const { status, quality, control, api, command, browser } = row;
  assert.ok(["absent", "pass", "fail"].includes(status));
  return { status, quality, existingReadControl: control, http: api.status, cliExit: command.code,
    action: browser?.available ?? null, sameText: browser?.available ? row.parity : null,
    markdownSHA256: browser?.available ? digest(browser.markdown) : null,
    elapsedMs: Math.round(row.elapsedMs), apiMs: Math.round(api.elapsedMs), cliMs: Math.round(command.elapsedMs),
    browserMs: browser ? Math.round(browser.elapsedMs) : null };
}
for (const [i, a] of before.rows.entries()) {
  const b = after.rows[i];
  assert.deepEqual([a.id, a.profile, a.run], [b.id, b.profile, b.run]);
  assert.ok(["saved", "clean", "edge", "legacy"].includes(a.id));
  const input = manifest.find(r => r.run === a.run);
  let origin = null;
  if (input) {
    assert.match(input.profile, /^gpt-(?:6\.2-(?:astra|sol)|6\.1-terra)-(?:none|low|medium|high|xhigh|max)$/);
    assert.ok(["fee-policy", "fee-clean"].includes(input.caseId));
    const turns = input.turns, first = turns[0];
    assert.ok(turns.every(t => t.provider === "openai-codex" && t.responseModel === null &&
      t.model === first.model && t.effort === first.effort && t.requestedEffort === first.requestedEffort));
    origin = { profile: input.profile, case: input.caseId, attempt: 1, receiptSHA256: input.sha256,
      provider: "openai-codex", model: first.model, requested: first.requestedEffort, outbound: first.effort, responseModel: null,
      findings: input.findingCount, turns: turns.length,
      historicalTokens: turns.every(t => Number.isFinite(t.tokens)) ? turns.reduce((n, t) => n + t.tokens, 0) : null,
      historicalMs: Math.round(input.elapsedMs) };
  }
  console.log(JSON.stringify({ case: a.id, origin, before: measures(a), after: measures(b) }));
}
