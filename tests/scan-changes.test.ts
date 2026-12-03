import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { chargeHistory } from "../evals/scan-changes/fixture.ts";

test("a corrected legacy finding without saved citations can still be compared and exported", async () => {
  const f = await chargeHistory();
  const db = new DatabaseSync(f.database);
  try {
    const issues = (await f.api(`issues?repo=${f.repo}`)).data;
    const original = issues.find((i: any) => i.finding.claim.subject.path === "pricing.ts");
    const { evidence, ...legacy } = original.finding;
    assert.ok(evidence.length);
    db.prepare("UPDATE findings SET record=? WHERE run=? AND key=?").run(JSON.stringify(legacy), original.lastRun, legacy.key);
    const head = await f.next();
    const report = (await f.api(`scan-changes?repo=${f.repo}`)).data;
    const item = report.checks[0].items.find((i: any) => i.issue === original.id);
    assert.equal(item.kind, "corrected");
    assert.deepEqual(item.before, []);
    assert.ok(item.after.length && item.after.every((c: any) => c.revision === head));
    const res = await fetch(f.url() + "/v1/finding-markdown?" + new URLSearchParams({ repo: f.repo, issue: original.id }));
    assert.equal(res.status, 200);
    const text = await res.text();
    for (const expected of [f.first, head, "No source citations recorded.", "Recorded correction"]) assert.ok(text.includes(expected));
  } finally { db.close(); await f.close(); }
});
import { git } from "../packages/git/snapshot.ts";

test("watched scan changes compare saved receipts, canonical issues and explicit corrections across retries, idle polls and restarts", async () => {
  const f = await chargeHistory();
  const path = `scan-changes?repo=${f.repo}`;
  const report = async () => {
    const r = await f.api(path);
    assert.equal(r.status, 200, `scan changes: ${r.status} ${JSON.stringify(r.data)}`);
    return r.data;
  };
  try {
    const first = await report();
    assert.equal(first.revision, f.first);
    assert.equal(first.previousRevision, null);
    assert.equal(first.checks[0].status, "first");
    assert.deepEqual(first.checks[0].items, []);
    assert.equal((await f.api("scan-changes")).status, 400);
    assert.equal((await f.api("scan-changes?repo=unknown")).status, 404);
    const before = (await f.api(`issues?repo=${f.repo}`)).data;
    const original = before.find((i: any) => i.finding.claim.subject.path === "pricing.ts");
    await f.api("tags", { repo: f.repo, issue: original.id, action: "add", tag: "reviewed" });
    const head = await f.next(true);
    const partial = await report();
    assert.equal(partial.previousRevision, f.first);
    assert.equal(partial.checks[0].status, "partial");
    assert.equal(partial.checks[0].current.status, "incomplete");
    assert.deepEqual(partial.checks[0].items, []);
    await f.retry();
    const compared = await report();
    const check = compared.checks[0];
    assert.equal(compared.revision, head);
    assert.equal(compared.previousRevision, f.first);
    assert.equal(check.status, "compared");
    assert.equal(check.previous.run, first.checks[0].current.run);
    assert.notEqual(check.current.run, partial.checks[0].current.run);
    assert.equal((await f.api(`check-runs/${check.current.run}`)).data.revision, head);
    assert.deepEqual(check.items.map((i: any) => i.kind).sort(), ["corrected", "new", "still-open", "unconfirmed"]);
    const fixed = check.items.find((i: any) => i.kind === "corrected");
    assert.equal(fixed.issue, original.id);
    assert.deepEqual(fixed.before, original.finding.evidence);
    assert.ok(fixed.tags.includes("reviewed"));
    assert.ok(fixed.after.length && fixed.after.every((c: any) => c.revision === head));
    const omitted = check.items.find((i: any) => i.kind === "unconfirmed");
    assert.ok(omitted.before.length);
    assert.deepEqual(omitted.after, []);
    const entries = f.entries();
    await f.poll();
    assert.deepEqual(await report(), compared);
    await f.restart();
    assert.deepEqual(await report(), compared);
    const { stdout } = await promisify(execFile)(process.execPath, ["apps/cli/main.mjs", "get-scan-changes", "--repo", f.repo], {
      env: { ...process.env, CRAWLER_PORT: new URL(f.url()).port },
    });
    assert.deepEqual(JSON.parse(stdout), compared);
    assert.equal(f.entries(), entries);
    await f.rewind();
    const rewind = await report();
    assert.equal(rewind.revision, f.first);
    assert.equal(rewind.previousRevision, head);
    assert.equal(rewind.checks[0].previous.run, check.current.run);
    // A → B → A → B reuses an immutable B receipt. Its once-new issue isn't a first report twice.
    const [{ source }] = (await f.api("watches")).data;
    git(source, ["switch", "main"]);
    await f.poll();
    const replay = await report();
    assert.equal(replay.checks[0].current.run, check.current.run);
    assert.equal(replay.checks[0].items.find((i: any) => i.issue === check.items.find((x: any) => x.kind === "new").issue).kind,
      "seen-again", "return to cached head must not re-introduce a first-report transition");
    await f.restart("next-version");
    const config = await report();
    assert.equal(config.checks[0].status, "partial");
    assert.deepEqual(config.checks[0].items, []);
  } finally { await f.close(); }
});
