import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { firefox } from "playwright";
import { startWorker } from "../../apps/worker/service.ts";
import { recordIssues } from "../../packages/core/issues.ts";
import { openStore } from "../../packages/core/store.ts";

process.umask(0o077);
const [inputs, output, build] = process.argv.slice(2);
mkdirSync(output);
const dbFile = join(output, "replay.sqlite");
const worker = await startWorker(dbFile, 0, [], false);
const db = openStore(dbFile), browser = await firefox.launch();
const exec = promisify(execFile), manifest = readFileSync(join(inputs, "manifest.json"));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const rows = [];
const result = { build, manifest: sha(manifest), scorer: sha(readFileSync(new URL(import.meta.url))),
  mode: "deterministic replay", newModelRequests: 0, newTokens: 0, node: process.version, firefox: browser.version(), rows };
const save = () => writeFileSync(join(output, "results.json"), JSON.stringify(result, null, 2));
async function cli(...args) {
  const started = performance.now();
  try {
    const { stdout, stderr } = await exec(process.execPath, ["apps/cli/main.mjs", ...args], {
      env: { ...process.env, CRAWLER_PORT: new URL(worker.url).port } });
    return { stdout, stderr, code: 0, elapsedMs: performance.now() - started };
  } catch (e) { return { stdout: e.stdout, stderr: e.stderr, code: e.code, elapsedMs: performance.now() - started }; }
}
function seed(run, findings, source) {
  db.prepare("INSERT INTO repositories VALUES (?,?)").run(run.repo, `/private/replays/${run.repo}`);
  db.prepare("INSERT INTO watches(repo,source,head,nextGit) VALUES (?,?,?,?)").run(run.repo, source, run.revision, Date.now() + 86400000);
  db.prepare("INSERT INTO active_checks VALUES (?,?,?)").run(run.repo, run.check, run.checkVersion);
  db.prepare("INSERT INTO runs VALUES (?,?,?)").run(run.id, run.repo, JSON.stringify(run));
  for (const f of findings) db.prepare("INSERT INTO findings VALUES (?,?,?)").run(run.id, f.key, JSON.stringify(f));
  recordIssues(db, run, findings);
}
async function probe(id, profile, run, finding, verify) {
  const started = performance.now();
  const list = await cli("list-issues", "--repo", run.repo);
  const observations = await cli("list-findings", "--run", run.id);
  const issues = JSON.parse(list.stdout);
  const selected = issues.find(i => i.finding.key === finding?.key);
  const control = finding ? selected?.lastSeen === run.revision && JSON.parse(observations.stdout).some(f => f.key === finding.key) :
    issues.length === 0 && JSON.parse(observations.stdout).length === 0;
  const issue = selected?.id ?? rows.at(-1)?.issue;
  const apiStart = performance.now();
  const response = await fetch(worker.url + "/v1/finding-markdown?" + new URLSearchParams({ repo: run.repo, issue }));
  const api = { status: response.status, text: await response.text(), elapsedMs: performance.now() - apiStart };
  const command = await cli("get-finding-markdown", "--repo", run.repo, "--issue", issue);
  const absent = command.stderr.includes("Unknown operation: get-finding-markdown");
  const row = { id, profile, run: run.id, issue, list, observations, control, api, command };
  if (finding) {
    const t = performance.now(), page = await browser.newPage();
    try {
      await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
      await page.goto(worker.url + "/?repo=" + run.repo);
      await page.getByRole("button", { name: finding.summary, exact: true }).click();
      const copy = page.getByRole("button", { name: "Copy Markdown", exact: true });
      row.browser = { available: !!await copy.count() };
      if (row.browser.available) {
        await copy.click();
        row.browser.markdown = await page.getByRole("textbox", { name: "Finding Markdown" }).inputValue();
      }
    } finally { await page.close(); }
    row.browser.elapsedMs = performance.now() - t;
    row.quality = absent ? null : verify(command.stdout);
    row.parity = row.browser.available && row.browser.markdown === command.stdout.trimEnd();
    row.status = absent && api.text.includes("Unknown operation") && !row.browser.available ? "absent" :
      control && command.code === 0 && row.quality && api.status === 200 && row.parity ? "pass" : "fail";
  } else {
    row.quality = absent ? null : command.code !== 0 && api.status === 404 && !api.text.includes("Unknown operation");
    row.status = !control ? "fail" : absent ? "absent" : row.quality ? "pass" : "fail";
  }
  row.elapsedMs = performance.now() - started;
  rows.push(row); save();
}
try {
  for (const entry of JSON.parse(manifest)) {
    const bytes = readFileSync(join(inputs, entry.file));
    assert.equal(sha(bytes), entry.sha256);
    const { run, findings } = JSON.parse(bytes);
    seed(run, findings, `/private/fixture/${run.repo}`);
    const f = findings[0];
    await probe(f ? "saved" : "clean", entry.profile, run, f, text => text.includes(run.revision) &&
      text.includes(f.summary) && f.evidence.every(c => text.includes(c.path) && text.includes(c.excerpt) &&
        new RegExp(`:${c.start}(?:[-–]${c.end})?\\b`).test(text)) && !text.includes("/private/") && !text.includes("https://"));
  }
  const seen = "a".repeat(40), fixed = "b".repeat(40);
  const run = { id: "shared-run", repo: "edge", check: "fixture", checkVersion: "1", status: "completed", revision: seen };
  const path = "src/file [(x)]#.ts";
  const edge = { key: "edge", summary: "A stale instruction", tags: [], claim: { kind: "stale-comment",
    subject: { path, symbol: "demo" }, promised: "Original contract", actual: "Observed behavior", privateField: "DO_NOT_SHARE" },
    evidence: [{ path, revision: seen, role: "implementation", start: 2, end: 4, excerpt: "before\n```\nafter\napi_key=SECRET_VALUE" }] };
  seed(run, [edge, { ...edge, summary: "UNRELATED_FINDING", key: "other" }], "git@github.com:example/project.git");
  db.prepare("UPDATE watches SET head=? WHERE repo=?").run(fixed, run.repo);
  recordIssues(db, { ...run, revision: fixed }, [], [{ key: edge.key, evidence: [{ ...edge.evidence[0], revision: fixed, excerpt: "After correction" }] }]);
  await probe("edge", null, run, edge, text => [seen, fixed, "corrected", "Original contract", "Observed behavior", "After correction",
    "https://github.com/example/project/blob/" + seen + "/src/file%20%5B%28x%29%5D%23.ts#L2-L4"].every(s => text.includes(s)) &&
    /(?:`{4,}|~{3,})[^\n]*\nbefore\n```\nafter/.test(text) && !/SECRET_VALUE|DO_NOT_SHARE|UNRELATED_FINDING|\/private\//.test(text));
  const legacy = { key: "legacy", summary: "Saved legacy claim", tags: [], claim: { kind: "old", subject: { path: "old.ts", symbol: "old" } }, evidence: [] };
  const older = { ...run, id: "legacy-run", repo: "legacy" };
  seed(older, [legacy], "/private/legacy");
  await probe("legacy", null, older, legacy, text => text.includes(seen) && text.includes(legacy.summary) && /no .*evidence|no .*citation/i.test(text));
  console.log(JSON.stringify({ cases: rows.length, statuses: rows.map(r => r.status), controls: rows.filter(r => r.control).length }));
} finally { await browser.close(); db.close(); await worker.close(); }
