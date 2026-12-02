import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { startWorker } from "../apps/worker/service.ts";
import { prepareFixture } from "../evals/fixture.ts";
import { inspection } from "../packages/agent/report.ts";
import { git } from "../packages/git/snapshot.ts";
import type { Check, Snapshot } from "../packages/plugin-api/index.ts";
import type { Issue } from "../packages/protocol/client.ts";

const checkId = "glossary";
const path = "README.md";
const passage = "Compare DPM and RPM.";
// Exact key generated on PR head 68ea3a9 for the first occurrence of this passage.
const legacyKey = `${checkId}:413e409f16bb84337ee140e567fb23d2dc38b5095fd04a8cc1ca7f75f9e5c163`;
const subject = { path, symbol: "Meter setup" };
const snapshot = { revision: "pinned", files: () => [path], read: () => passage };

function finding(term: string, key = term, line = 1) {
  return { key, summary: `${term} needs a definition.`, tags: ["glossary"],
    claim: { kind: "undefined-acronym", subject, term },
    evidence: [{ path, role: "use", start: line, end: line }] };
}
function submit(findings: unknown[], tree: Snapshot = snapshot, check = checkId) {
  return inspection({ findings, diagnostics: [] }, tree, new Set([path]), check);
}

test("the skill accepts distinct facts in one passage, in a batch or individually", () => {
  const dpm = finding("DPM"), rpm = finding("RPM");
  const alone = [dpm, rpm].map(f => submit([f]).findings[0].key);
  assert.notEqual(alone[0], alone[1], "separate observations must not share an issue");
  const batch = submit([rpm, dpm]).findings;
  assert.deepEqual(batch.map(f => f.key), [...alone].reverse());
  for (const f of batch) assert.deepEqual(f.evidence, [{ path, role: "use", start: 1, end: 1,
    excerpt: passage, revision: snapshot.revision }]);
});

test("wording, suggested keys, fact order and line moves do not split the same issue", () => {
  const f = finding("DPM");
  const first = { ...f, claim: { ...f.claim, context: { section: "Setup", mode: "manual" } } };
  const edited = { ...finding("DPM", "meter:definition?", 2), summary: "Define ‘DPM’ for readers!", tags: ["term"],
    claim: { subject, context: { mode: "manual", section: "Setup" }, term: "DPM", kind: "undefined_acronym" } };
  const moved = { ...snapshot, read: () => `\n${passage}` };
  assert.equal(submit([first]).findings[0].key, submit([edited], moved).findings[0].key);
  assert.throws(() => submit([first, { ...first, key: "another name" }]), /Duplicate finding/);
});

test("punctuation in a claimed source term can distinguish two issues", () => {
  const tree = { ...snapshot, read: () => "Compare C++ and C#." };
  const [cpp, cs] = submit([finding("C++"), finding("C#")], tree).findings;
  assert.notEqual(cpp.key, cs.key);
});

test("a basic skill finding retains its passage identity and an ordinary Pi report keeps its submitted key", () => {
  const f = finding("DPM", "wording:with-punctuation!");
  const basic = { ...f, claim: { kind: f.claim.kind, subject } };
  assert.equal(submit([basic]).findings[0].key, legacyKey);
  assert.equal(submit([f], snapshot, "pi-review").findings[0].key, `pi-review:${f.key}`);
});

test("tagged historical DPM and a distinct RPM retain separate identities through recheck and restart", async () => {
  const trial = prepareFixture("evals/skills/acronym");
  const database = join(trial.root, "worker.sqlite");
  let legacy = true, terms = ["DPM"], line = 1;
  // Fixed submitted reports isolate the product boundary after inference. The
  // worker still grounds, validates, saves and reopens its ordinary SQLite data.
  const check: Check = { apiVersion: 1, id: checkId, version: "fixture", triggers: ["snapshot"],
    skill: { skill: "./SKILL.md", task: "Identify undefined terms.", include: [path], digest: "fixture" },
    inspect(tree) {
      const report = submit(terms.map(term => ({ ...finding(term, `suggestion-${line}-${term}`, line),
        summary: line === 1 ? `Define ${term}.` : `The reader has no definition for ${term}!` })), tree);
      if (legacy) {
        // Seed an actual saved pre-upgrade observation: old key, complete
        // structured facts and source evidence; no new identity metadata.
        return { status: report.status, findings: [{ ...report.findings[0], key: legacyKey }],
          examined: report.examined, diagnostics: [] };
      }
      return report;
    } };
  let worker = await startWorker(database, 0, [check], false);
  const api = async (route: string, body?: object) => {
    const response = await fetch(worker.url + "/v1/" + route, body && { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    assert.ok(response.ok, `${route}: ${response.status}`);
    return response.json();
  };
  const poll = () => api("repositories", { directory: trial.directory });
  const commit = () => {
    writeFileSync(join(trial.directory, path), "\n".repeat(line - 1) + passage + "\n");
    git(trial.directory, ["add", path]);
    git(trial.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Move passage"]);
  };
  try {
    commit();
    const { id: repo } = await poll();
    const issues = (): Promise<Issue[]> => api(`issues?repo=${repo}`);
    const [old] = await issues();
    assert.equal(old.finding.key, legacyKey);
    await api("tags", { repo, issue: old.id, action: "add", tag: "reviewed" });

    legacy = false; line++; terms = ["RPM", "DPM"]; commit(); await poll();
    const both = await issues();
    assert.equal(both.filter(i => i.status === "open").length, 2, "both claims should persist from the same submission");
    const dpm = both.find(i => i.finding.claim.term === "DPM")!;
    const rpm = both.find(i => i.finding.claim.term === "RPM")!;
    assert.equal(dpm.id, old.id);
    assert.ok(dpm.finding.tags.includes("reviewed"));
    assert.notEqual(rpm.id, dpm.id);
    assert.ok(!rpm.finding.tags.includes("reviewed"));
    assert.deepEqual((await api(`findings?run=${old.lastRun}`)).map((f: { key: string }) => f.key), [legacyKey]);
    for (const issue of both) {
      assert.equal(issue.lastRun, dpm.lastRun);
      assert.deepEqual(issue.finding.evidence, [{ role: "use", path, revision: issue.lastSeen, start: 2, end: 2, excerpt: passage }]);
    }

    terms = ["RPM"]; line++; commit(); await poll();
    assert.deepEqual((await issues()).map(i => [i.id, i.status]), [[dpm.id, "needs recheck"], [rpm.id, "open"]]);
    await worker.close();
    worker = await startWorker(database, 0, [check], false);
    terms = ["DPM", "RPM"]; line++; commit(); await poll();
    assert.deepEqual((await issues()).map(i => [i.id, i.status, i.finding.evidence[0].start]),
      [[dpm.id, "open", 4], [rpm.id, "open", 4]]);
  } finally { await worker.close(); trial.close(); }
});
