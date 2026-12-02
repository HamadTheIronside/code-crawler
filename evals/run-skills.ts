// Live opt-in proof. Run from the repository root with a fresh packed installation.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { loadProfile } from "./profiles.ts";
import { prepareFixture } from "./fixture.ts";
import { snapshot } from "../packages/git/snapshot.ts";
import type { CheckRun, Finding } from "../packages/protocol/client.ts";

const { values } = parseArgs({ options: { installed: { type: "string" }, out: { type: "string" },
  profiles: { type: "string" }, profile: { type: "string" } } });
if (!values.installed || !values.out || !values.profiles || !values.profile)
  throw new Error("Specify --installed <code-crawler package folder> --out <new directory> --profiles <file> --profile <name>");
const profile = loadProfile(values.profiles, values.profile);
const out = resolve(values.out);
mkdirSync(out, { mode: 0o700 });
mkdirSync(join(out, ".pi"));
writeFileSync(join(out, ".pi/settings.json"), JSON.stringify({ defaultProvider: profile.provider, defaultModel: profile.model,
  modelThinkingLevels: { [`${profile.provider}/${profile.model}`]: profile.effort } }));
const { startWorker } = await import(pathToFileURL(join(resolve(values.installed), "dist/apps/worker/service.js")).href);
const worker = await startWorker(join(out, "worker.sqlite"), 0, []);
async function request(path: string, method = "GET", data?: object) {
  const res = await fetch(worker.url + "/v1/" + path, { method,
    ...(data ? { headers: { "content-type": "application/json" }, body: JSON.stringify(data) } : {}) });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}
const labels = JSON.parse(readFileSync("evals/skills/labels.json", "utf8"));
const pin = "000650b156983f5159695b441477f4e63b25dc85";
try {
  await request("skills", "POST", { id: "no-ai-slop", source: "https://github.com/petergyang/no-ai-slop",
    ref: pin, entry: "skills/no-ai-slop/SKILL.md" });
  for (const [name, label] of Object.entries(labels) as [string, {
    subject?: string; line?: number; findings?: number; pattern?: string; term?: string
  }][]) {
    const trial = prepareFixture(join("evals/skills", name));
    try {
      const { id: repo } = await request("repositories", "POST", { directory: trial.directory });
      const acronym = name === "acronym";
      const check = acronym ? "acronyms" : "docs-voice";
      const config = { skill: acronym ? "./SKILL.md" : "installed:no-ai-slop", include: ["README.md"],
        task: acronym ? "Review this guide for first-time operators." : "Detect writing patterns in the author's own prose. Treat quoted examples as examples." };
      await request(`skill-checks/${repo}/${check}`, "PUT", config);
      // Re-register the same source to join reconciliation through the worker API.
      await request("repositories", "POST", { directory: trial.directory });
      const watch = (await request("watches")).find((w: { repo: string }) => w.repo === repo);
      const job = watch.current.find((c: { checkId: string }) => c.checkId === check);
      if (!job?.lastRun) throw new Error("No saved skill run");
      const run: CheckRun = await request("check-runs/" + job.lastRun);
      const findings: Finding[] = await request("findings?run=" + job.lastRun);
      const source = snapshot(trial.directory, trial.revision).read("README.md").split("\n");
      const anchor = label.line;
      const finding = findings[0];
      const detected = !!(anchor && findings.length === 1 && finding.claim.subject.path === label.subject &&
        (label.pattern ? [finding.claim.kind, finding.summary, ...finding.tags].join(" ").replace(/[-_]/g, " ")
          .toLowerCase().includes(label.pattern) : finding.summary.includes(label.term!)));
      const exact = detected && finding.evidence.length > 0 && finding.evidence.every(e =>
        e.path === label.subject && e.revision === trial.revision && e.start === anchor && e.end === anchor &&
        e.excerpt === source[anchor - 1]);
      const result = { name, label, profile, config, run, findings, detected, groundedSpan: !!exact };
      writeFileSync(join(out, name + ".json"), JSON.stringify(result, null, 2));
      console.log(JSON.stringify({ name, status: run.status, run: run.id, findings: findings.length, groundedSpan: !!exact }));
      const observed = run.agent?.turns.filter(t => t.provider || t.model) ?? [];
      if (run.status !== "completed" || !(anchor ? exact : findings.length === label.findings) || !observed.length ||
          !observed.every(t => t.provider === profile.provider && t.model === profile.model && (!profile.effort || t.requestedEffort === profile.effort)))
        process.exitCode = 1;
    } finally { trial.close(); }
  }
} finally { await worker.close(); }
