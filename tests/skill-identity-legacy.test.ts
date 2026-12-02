import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { startWorker } from "../apps/worker/service.ts";
import { prepareFixture } from "../evals/fixture.ts";
import { inspection } from "../packages/agent/report.ts";
import { git } from "../packages/git/snapshot.ts";
import type { Check } from "../packages/plugin-api/index.ts";
import type { Issue } from "../packages/protocol/client.ts";

test("a legacy issue that represented competing facts cannot give either new issue its ID or tags", async () => {
  const trial = prepareFixture("evals/skills/acronym");
  const database = join(trial.root, "worker.sqlite");
  const legacy = "glossary:413e409f16bb84337ee140e567fb23d2dc38b5095fd04a8cc1ca7f75f9e5c163";
  const path = "README.md";
  let line = 1, terms: string[] = ["DPM"], historical = true;
  const check: Check = { apiVersion: 1, id: "glossary", version: "fixture", triggers: ["snapshot"],
    skill: { skill: "./SKILL.md", task: "Identify terms", include: [path], digest: "fixture" },
    inspect(tree) {
      const reports = terms.map(term => ({ key: term || "unspecified", summary: "Check meter terminology.", tags: [],
        claim: { kind: "undefined-acronym", subject: { path, symbol: "Meter setup" }, ...(term && { term }) },
        evidence: [{ path, role: "use", start: line, end: line }] }));
      const result = inspection({ findings: reports, diagnostics: [] }, tree, new Set([path]), check.id);
      return historical ? { status: result.status, diagnostics: [], examined: result.examined,
        findings: [{ ...result.findings[0], key: legacy }] } : result;
    } };
  let worker = await startWorker(database, 0, [check], false);
  const api = async (route: string, body?: object) => {
    const r = await fetch(worker.url + "/v1/" + route, body && { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    assert.ok(r.ok, route); return r.json();
  };
  const advance = async () => {
    writeFileSync(join(trial.directory, path), "\n".repeat(line - 1) + "Compare DPM and RPM.\n");
    git(trial.directory, ["add", path]);
    git(trial.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Move passage"]);
    return api("repositories", { directory: trial.directory });
  };
  try {
    const { id: repo } = await advance();
    const issues = (): Promise<Issue[]> => api(`issues?repo=${repo}`);
    const [old] = await issues();
    await api("tags", { repo, issue: old.id, action: "add", tag: "legacy-review" });
    line++; terms = ["RPM"]; await advance();
    const [conflated] = await issues();
    assert.equal(conflated.id, old.id);
    assert.equal(conflated.finding.claim.term, "RPM");
    historical = false; line++; terms = ["RPM", "DPM", ""]; await advance();
    const split = await issues();
    assert.equal(split.find(i => i.id === old.id)?.status, "needs recheck", "never infer which old claim owned the tag");
    const current = split.filter(i => i.status === "open");
    assert.equal(new Set(current.map(i => i.finding.key)).size, 3);
    assert.ok(current.every(i => i.id !== old.id && !i.finding.tags.includes("legacy-review")));
    assert.equal((await api(`findings?run=${old.lastRun}`))[0].claim.term, "DPM");
    assert.equal((await api(`findings?run=${conflated.lastRun}`))[0].claim.term, "RPM");
    await worker.close(); worker = await startWorker(database, 0, [check], false);
    line++; terms.reverse(); await advance();
    assert.deepEqual((await issues()).map(i => [i.id, i.status, i.finding.tags]), split.map(i => [i.id, i.status, i.finding.tags]));
  } finally { await worker.close(); trial.close(); }
});
