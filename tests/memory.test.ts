import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git } from "../packages/git/snapshot.ts";
import { prepareFixture } from "../evals/fixture.ts";
import { startWorker } from "../apps/worker/service.ts";
import { sourceChecks } from "../packages/checks/index.ts";

test("Memory distinguishes a cross-workspace call from its changing effect in the unchanged caller", async () => {
  const input = mkdtempSync(join(tmpdir(), "crawler-map-"));
  const write = (p: string, value: string) => writeFileSync(join(input, p), value);
  for (const dir of ["checkout", "inventory", "profiles"]) mkdirSync(join(input, "apps", dir), { recursive: true });
  write("package.json", JSON.stringify({ workspaces: ["apps/*"] }));
  for (const dir of ["checkout", "inventory", "profiles"]) write(`apps/${dir}/package.json`, JSON.stringify({ name: `@suite/${dir}`, main: "index.ts" }));
  write("apps/checkout/index.ts", 'import { reserve } from "@suite/inventory";\nexport function checkout(qty: number) {\n  reserve(qty);\n}\n');
  write("apps/inventory/index.ts", 'let stock = 100;\nexport function reserve(qty: number) {\n  stock -= qty;\n}\n');
  write("apps/profiles/index.ts", 'export function name() { return "shopper"; }\n');
  const trial = prepareFixture(input);
  const worker = await startWorker(join(trial.root, "worker.sqlite"), 0, sourceChecks, false);
  const register = async () => {
    const r = await fetch(worker.url + "/v1/repositories", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ directory: trial.directory }) });
    assert.ok(r.ok); return (await r.json()).id;
  };
  try {
    const repo = await register();
    const read = async () => {
      const r = await fetch(`${worker.url}/v1/memory?repo=${repo}`);
      assert.equal(r.status, 200); return r.json();
    };
    const a = await read();
    const caller = "apps/checkout/index.ts#checkout", callee = "apps/inventory/index.ts#reserve";
    assert.deepEqual(a.edges.map((edge: { from: string; to: string }) => [edge.from, edge.to]), [[caller, callee]]);
    const explanation = (map: typeof a) => map.explanations.find((e: { feature: string }) => e.feature === caller);
    assert.match(explanation(a).text, /stock -= qty/);
    assert.equal(a.nodes.length, 3);
    git(trial.directory, ["branch", "local-test-evidence"]);
    writeFileSync(join(trial.directory, "only-in-test.ts"), "export const testOnly = true;\n");
    git(trial.directory, ["switch", "local-test-evidence"]);
    git(trial.directory, ["add", "only-in-test.ts"]);
    const commit = (title: string) => git(trial.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", title]);
    commit("Evidence branch only"); git(trial.directory, ["switch", "main"]);
    writeFileSync(join(trial.directory, "apps/inventory/index.ts"), 'const requests: number[] = [];\nexport function reserve(qty: number) {\n  requests.push(qty);\n}\n');
    git(trial.directory, ["add", "apps/inventory/index.ts"]); commit("Record requests");
    await register();
    const b = await read();
    assert.notEqual(a.revision, b.revision);
    assert.equal(b.edges[0].to, callee);
    const stale = b.transitions.find((t: { status: string }) => t.status === "Needs recheck");
    assert.ok(stale.features.includes(caller));
    assert.ok(!stale.features.includes("apps/profiles/index.ts#name"));
    assert.equal(explanation(b).status, "Verified");
    assert.match(explanation(b).text, /requests\.push\(qty\)/);
    assert.doesNotMatch(explanation(b).text, /stock -= qty/);
    assert.ok(explanation(b).evidence.every((e: { revision: string }) => e.revision === b.revision));
    assert.doesNotMatch(JSON.stringify(b), /only-in-test/);
  } finally { await worker.close(); trial.close(); rmSync(input, { recursive: true, force: true }); }
});
