import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startWorker } from "../apps/worker/service.ts";
import { prepareFixture } from "../evals/fixture.ts";
import { git } from "../packages/git/snapshot.ts";

test("committed declarations select their own skill, task and scope at the watched SHA", async t => {
  const trial = prepareFixture("evals/cases/fee-policy/snapshot");
  t.after(() => trial.close());
  const pi = join(trial.root, "pi");
  mkdirSync(pi);
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = pi;
  t.after(() => {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  });
  const style = "Review the terminology in the manual.\n";
  const links = "Review links in release notes.\n";
  const task = "Check that each unit is defined.";
  const config = { skill: "./style/SKILL.md", task, include: ["*.ts"], exclude: ["*.ts"] };
  const linkConfig = { skill: "./links/SKILL.md", task: "Find outdated links.", include: ["release/*.md"] };
  for (const [folder, text] of [
    ["style", style], ["links", links],
    ["tool-dependent", "---\nallowed-tools: special-tool\n---\nReview the manual.\n"],
  ]) {
    mkdirSync(join(trial.directory, folder));
    writeFileSync(join(trial.directory, folder, "SKILL.md"), text);
  }
  writeFileSync(join(trial.directory, ".code-crawler.json"), JSON.stringify({ checks: {
    glossary: config, links: linkConfig, dependent: { ...config, skill: "./tool-dependent/SKILL.md" },
  } }));
  git(trial.directory, ["add", "."]);
  git(trial.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Register reviews"]);
  const revision = git(trial.directory, ["rev-parse", "HEAD"]).trim();
  writeFileSync(join(trial.directory, "style", "SKILL.md"), "Uncommitted replacement.");

  const worker = await startWorker(join(trial.root, "worker.sqlite"), 0, [], false);
  try {
    const registration = await fetch(worker.url + "/v1/repositories", { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ directory: trial.directory }) });
    assert.equal(registration.status, 200);
    const [watch] = await (await fetch(worker.url + "/v1/watches")).json();
    assert.equal(watch.head, revision);
    const run = async (id: string) => {
      const job = watch.current.find((entry: { checkId: string }) => entry.checkId === id);
      assert.ok(job?.lastRun, `No worker receipt for ${id}`);
      const response = await fetch(`${worker.url}/v1/check-runs/${job.lastRun}`);
      assert.equal(response.status, 200);
      return response.json();
    };
    const glossary = await run("glossary");
    assert.equal(glossary.status, "completed", `Committed skill with empty scope: ${glossary.diagnostics.join("; ")}`);
    assert.equal(glossary.revision, revision);
    assert.equal(glossary.skill.digest, createHash("sha256").update(style).digest("hex"));
    assert.deepEqual([glossary.skill.skill, glossary.skill.task, glossary.skill.include, glossary.skill.exclude],
      [config.skill, task, config.include, config.exclude]);
    assert.equal(glossary.eligibleFiles, 0);
    assert.equal(glossary.agent.requests, 0);
    assert.deepEqual(glossary.examined, []);
    assert.deepEqual(await (await fetch(`${worker.url}/v1/findings?run=${glossary.id}`)).json(), []);
    const linkCheck = await run("links");
    assert.equal(linkCheck.status, "completed");
    assert.equal(linkCheck.skill.digest, createHash("sha256").update(links).digest("hex"));
    assert.deepEqual([linkCheck.skill.skill, linkCheck.skill.task, linkCheck.skill.include],
      [linkConfig.skill, linkConfig.task, linkConfig.include]);
    assert.equal(linkCheck.agent.requests, 0);
    const dependent = await run("dependent");
    assert.equal(dependent.status, "incomplete");
    assert.match(dependent.diagnostics.join("; "), /declares tool requirements/);
  } finally { await worker.close(); }
});
