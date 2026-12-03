import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startWorker } from "../apps/worker/service.ts";
import { openStore } from "../packages/core/store.ts";
import { findingMarkdown } from "../packages/core/finding-markdown.ts";
import type { Issue } from "../packages/protocol/client.ts";

test("one saved issue exports safe Markdown with separately attributed observation and correction", async () => {
  const root = mkdtempSync(join(tmpdir(), "crawler-md-")), file = join(root, "store.sqlite");
  const worker = await startWorker(file, 0, [], false), db = openStore(file);
  const observed = "a".repeat(40), corrected = "b".repeat(40), path = "pkg/odd [name](`x`)#.ts";
  const citation = { path, revision: observed, role: "source", start: 2, end: 4, excerpt: "alpha\n```\nomega" };
  const observation = { key: "one", tags: [], summary: "Wrong charge [click](file:///home/OPERATOR/x)",
    claim: { kind: "stale-comment", subject: { path, symbol: "fee" }, promised: "2 percent", actual: "fixed amount",
      config: "PRIVATE_CONFIG" }, testEvidence: { output: "PRIVATE_LOG" },
    evidence: [citation, { ...citation, path: "/home/OPERATOR/id", excerpt: "EXCLUDED_FILE" },
      { ...citation, path: ".env.local", excerpt: "EXCLUDED_FILE" },
      { ...citation, excerpt: "Bearer SECRET_BEARER\npassword=SECRET_VALUE\nlocal: C:\\Users\\OPERATOR\\repo" }] };
  const url = (repo = "repo", issue = "one") => `${worker.url}/v1/finding-markdown?` + new URLSearchParams({ repo, issue });
  try {
    db.prepare("INSERT INTO repositories VALUES (?,?)").run("repo", join(root, "OPERATOR"));
    db.prepare("INSERT INTO watches(repo,source,head) VALUES (?,?,?)").run("repo", "git@github.com:org/project.git", corrected);
    db.prepare("INSERT INTO active_checks VALUES ('repo','check','1')").run();
    db.prepare("INSERT INTO runs VALUES ('run','repo','{}')").run();
    db.prepare("INSERT INTO findings VALUES (?,?,?)").run("run", "one", JSON.stringify(observation));
    db.prepare(`INSERT INTO issues(id,repo,checkId,key,lastRun,lastSeen,checked,status,correctedAt,resolutionEvidence)
      VALUES ('one','repo','check','one','run',?,?,'corrected',?,?)`).run(observed, corrected, corrected,
        JSON.stringify([{ ...citation, revision: corrected, excerpt: "fixed citation" }]));
    const response = await fetch(url());
    assert.equal(response.status, 200, "a saved issue has a Markdown export");
    assert.match(response.headers.get("content-type") ?? "", /^text\/markdown/);
    const text = await response.text();
    for (const literal of ["Wrong charge", "2 percent", "fixed amount", "corrected", observed, corrected, "fixed citation",
      "alpha\n```\nomega", `https://github.com/org/project/blob/${observed}/pkg/odd%20%5Bname%5D%28%60x%60%29%23.ts#L2-L4`,
      `https://github.com/org/project/blob/${corrected}/`]) assert.ok(text.includes(literal), literal);
    assert.doesNotMatch(text, /OPERATOR|EXCLUDED_FILE|PRIVATE_|SECRET_|file:\/\/|\.env\.local/);
    assert.match(text, /(?:`{4,}|~{3,})\nalpha\n```\nomega\n(?:`{4,}|~{3,})/);
    for (const [repo, issue] of [["repo", "other"], ["elsewhere", "one"]]) assert.equal((await fetch(url(repo, issue))).status, 404);
    assert.equal((await fetch(url("", "one"))).status, 400);
    db.prepare("UPDATE watches SET source=?,head=?").run("/local/OPERATOR", "c".repeat(40));
    const stale = await (await fetch(url())).text();
    assert.match(stale, /needs recheck/);
    assert.doesNotMatch(stale, /https:\/\/|OPERATOR/);
    assert.ok(stale.includes(observed) && !stale.includes("c".repeat(40)));
  } finally { db.close(); await worker.close(); rmSync(root, { recursive: true }); }
});

test("legacy exports link the inspected commit without citations; untrusted remotes and credentials stay private", () => {
  const revision = "1".repeat(64), path = "src/two  spaces.ts";
  const issue: Issue = { id: "saved", repo: "repo", check: "fixture", lastRun: "run", lastSeen: revision,
    status: "needs recheck", correctedAt: null, resolutionEvidence: [],
    finding: { key: "key", tags: [], claim: { kind: "legacy", subject: { path, symbol: "value" } },
      summary: "Old claim", evidence: [] } };
  for (const [source, link] of [
    ["https://github.com/acme/demo.git", "https://github.com/acme/demo/commit/"],
    ["ssh://git@gitlab.com/acme/team/demo.git", "https://gitlab.com/acme/team/demo/-/commit/"],
    ["git@bitbucket.org:acme/demo.git", "https://bitbucket.org/acme/demo/commits/"],
  ]) {
    const text = findingMarkdown(issue, source);
    assert.ok(text.includes(link + revision), "the commit remains browsable when no excerpts were saved");
    assert.ok(text.includes(path), "preserve exact internal spaces in the repository path");
    assert.match(text, /No source citations/);
  }
  issue.finding.evidence = [{ path, role: "example", start: 5, end: 9, revision,
    excerpt: "Example AWS ID AKIAIOSFODNN7EXAMPLE\nExample session eyJ0eXAiOiJKV1QifQ.eyJpc3MiOiJ0ZXN0In0.signature\nRead //HOST/private/file" }];
  for (const source of ["https://token@github.com/org/demo", "https://github.com.evil.invalid/org/demo",
    "https://github.com/org/demo?token=x", "https://github.com:org/demo", "/private/mirror"]) {
    const text = findingMarkdown(issue, source);
    assert.doesNotMatch(text, /https?:\/\/|AKIAIOS|eyJ0eX|HOST\/private/);
    assert.ok(text.includes(path + ":5–9"));
  }
  for (const [source, suffix] of [["git@gitlab.com:acme/team/demo.git", "#L5-9"], ["git@bitbucket.org:acme/demo.git", "#lines-5:9"]]) {
    assert.ok(findingMarkdown(issue, source).includes("/src/two%20%20spaces.ts" + suffix + ")"));
  }
});
