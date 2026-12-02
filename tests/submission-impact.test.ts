import assert from "node:assert/strict";
import test from "node:test";
import { compareFeedback, compareFindings } from "../evals/pr1-revisions/submission-comparison.mjs";
import { replaySkill } from "../evals/pr1-revisions/replay-peer.mjs";
import { prepareFixture } from "../evals/fixture.ts";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { snapshot } from "../packages/git/snapshot.ts";
import { definition } from "../packages/checks/skills/definition.ts";
import { piSkillCheck } from "../packages/agent/inspect.ts";

test("replay tolerates transport envelope changes but rejects different tool text, details or error status", () => {
  const before = [{role:"toolResult", toolCallId:"a", toolName:"submit_review", content:[{type:"text",text:"Review accepted"}], isError:false, timestamp:1}];
  assert.doesNotThrow(() => compareFeedback(before,[{...before[0],toolCallId:"b",timestamp:2,durationMs:3}]));
  for (const change of [{content:[]},{details:{accepted:false}},{isError:true}])
    assert.throws(() => compareFeedback(before,[{...before[0],...change}]),/feedback/);
});

test("offline peer feeds fixed arguments to the real skill tool and retains the complete read and submit feedback", async () => {
  const f = prepareFixture("evals/skills/acronym");
  const prior = process.env.PI_CODING_AGENT_DIR;
  const agentDir = join(f.root,"pi");
  mkdirSync(agentDir);
  process.env.PI_CODING_AGENT_DIR = agentDir;
  try {
    const calls = [
      [{name:"read_source",arguments:{path:"README.md"}}],
      [{name:"submit_review",arguments:{findings:[],diagnostics:[]}}]
    ];
    const tree = snapshot(f.directory,f.revision);
    const skill = definition("guide",{skill:"./SKILL.md",task:"Review the guide",include:["README.md"]},tree,
      () => { throw new Error("Expected committed skill"); });
    const result = await replaySkill({scope:skill, tree, state:f.root, agentDir, calls, piSkillCheck});
    assert.equal(result.inspection?.status,"completed");
    assert.equal(result.responses.length,2);
    assert.deepEqual(result.responses[0].details,{path:"README.md",revision:f.revision});
    assert.deepEqual(result.responses[1].content,[{type:"text",text:"Review accepted"}]);
  } finally {
    if (prior === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR=prior;
    f.close();
  }
});

test("compare actual key values without masking citation or claim drift", () => {
  const f = {key:"old", evidence:[{path:"a.md",start:2,end:2}], claim:{kind:"padding"}};
  assert.equal(compareFindings([f],[f]),"unchanged");
  assert.equal(compareFindings([f],[{...f,key:"new"}]),"changed");
  assert.throws(() => compareFindings([f],[{...f,key:"new",evidence:[]}]),/observation/);
  assert.equal(compareFindings([],[]),"empty");
});
