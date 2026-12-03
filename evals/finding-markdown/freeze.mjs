import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

process.umask(0o077);
const [original, sol, output] = process.argv.slice(2);
mkdirSync(output);
const manifest = [];
for (const model of ["gpt-6.2-astra", "gpt-6.1-terra", "gpt-6.2-sol"]) {
  const efforts = ["low", "medium", "high", "xhigh", "max"];
  if (model === "gpt-6.1-terra") efforts.unshift("none");
  for (const effort of efforts) {
    const profile = `${model}-${effort}`;
    for (const caseId of ["fee-policy", "fee-clean"]) {
      const origin = resolve(model === "gpt-6.2-sol" ? sol : original, profile, caseId, "1/record.json");
      const bytes = readFileSync(origin), saved = JSON.parse(bytes);
      assert.deepEqual(saved.profile, { name: profile, provider: "openai-codex", model, effort: effort === "none" ? "off" : effort });
      assert.equal(saved.caseId, caseId);
      const { turns, elapsedMs, runtime } = saved.run.agent;
      assert.ok(turns.length && turns.every(t => t.provider === "openai-codex" && t.model === model && t.effort === effort));
      const file = `${profile}-${caseId}.json`;
      writeFileSync(join(output, file), bytes, { flag: "wx" });
      manifest.push({ profile, caseId, origin, file, sha256: createHash("sha256").update(bytes).digest("hex"),
        run: saved.run.id, runtime, elapsedMs, turns, revision: saved.revision, findingCount: saved.findings.length });
    }
  }
}
assert.equal(new Set(manifest.map(r => r.run)).size, 32);
writeFileSync(join(output, "manifest.json"), JSON.stringify(manifest, null, 2));
