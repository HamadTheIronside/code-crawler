import test from "node:test";
import assert from "node:assert/strict";
import { inspection } from "../packages/agent/report.ts";

test("paraphrasing a diagnosis or fix cannot turn one cited term into two findings", () => {
  const path = "README.md", text = "Compare DPM and RPM.";
  const snapshot = { revision: "pinned", files: () => [path], read: () => text };
  const report = (key: string, facts: object) => ({ key, summary: key, tags: [], claim: {
    kind: "undefined-acronym", subject: { path, symbol: "Meter setup" }, ...facts },
    evidence: [{ path, role: "use", start: 1, end: 1 }] });
  const submit = (...findings: ReturnType<typeof report>[]) => inspection(
    { findings, diagnostics: [] }, snapshot, new Set([path]), "glossary").findings;
  const original = report("DPM lacks an expansion.", { term: "DPM", actual: "Not spelled out.", fix: "Provide the full name." });
  const edited = report("Explain this abbreviation!", { actual: "Readers cannot identify the unit.", citedTerm: "DPM" });
  assert.equal(submit(original)[0].key, submit(edited)[0].key);
  assert.throws(() => submit(original, edited), /Duplicate finding/);
  const differentFix = report("Use a different remedy", { term: "DPM", fix: "RPM" });
  assert.throws(() => submit(original, differentFix), /Duplicate finding/, "a proposed fix is not another target");
  // Neither copied full evidence, free text, nor a substring of a different
  // source identifier names a narrower target in this passage.
  const bare = report("Missing definition", {});
  const commentary = report("Unfamiliar to readers", { quote: text, fragment: "PM", fix: "Explain the term." });
  assert.equal(submit(commentary)[0].key, submit(bare)[0].key);
  assert.throws(() => submit(bare, commentary), /Duplicate finding/);
});
