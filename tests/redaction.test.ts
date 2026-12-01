import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prepareFixture } from "../evals/fixture.ts";
import { git } from "../packages/git/snapshot.ts";
import { startWorker } from "../apps/worker/service.ts";

test("credential-bearing report keys and quoted excerpts are filtered before SQLite and HTTP display", async () => {
  const trial = prepareFixture("evals/cases/fee-policy/snapshot");
  const sentinel = "synthetic, private sentinel";
  writeFileSync(join(trial.directory, "config.ts"), `export const password = "${sentinel}";\n`);
  git(trial.directory, ["add", "config.ts"]);
  git(trial.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Synthetic credential"]);
  const database = join(trial.root, "worker.sqlite");
  const worker = await startWorker(database, 0, [{ id: "redaction-proof", apiVersion: 1, version: "1", triggers: ["snapshot"],
    inspect(s) {
      const path = "config.ts", excerpt = s.read(path).trimEnd();
      return { status: "completed", examined: [{ path, detail: "Read synthetic example" }], diagnostics: [], findings: [
        { key: excerpt, summary: excerpt, tags: [], claim: { kind: "example", subject: { path, symbol: "password" } },
          evidence: [{ path, role: "example", revision: s.revision, start: 1, end: 1, excerpt }] }] };
    } }], false);
  try {
    const r = await fetch(worker.url + "/v1/repositories", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ directory: trial.directory }) });
    const { id } = await r.json();
    const [item] = await (await fetch(worker.url + "/v1/issues?repo=" + id)).json();
    assert.match(item.finding.summary, /\[redacted\]/);
    for (const route of [`issues?repo=${id}`, `findings?run=${item.lastRun}`, `source?repo=${id}&revision=${item.lastSeen}&path=config.ts`]) {
      const response = await fetch(`${worker.url}/v1/${route}`);
      assert.equal(response.status, 200); assert.ok(!(await response.text()).includes("private sentinel"));
    }
    assert.ok(!readFileSync(database).includes(Buffer.from("private sentinel")));
  } finally { await worker.close(); trial.close(); }
});
