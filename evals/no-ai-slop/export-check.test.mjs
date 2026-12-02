import assert from "node:assert/strict";
import test from "node:test";
import { verifyCandidateExport } from "./verify.mjs";
import { summarize } from "./assessment.mjs";

test("offline verification rejects a duplicated first attempt or a headline that disagrees with the per-case evidence",()=>{
  const plan={candidate:{ref:"build"},profiles:[{id:"setting"}],cases:[{id:"one",role:"positive",revision:"abc"},{id:"two",role:"control",revision:"def"}]};
  const trials=plan.cases.map(c=>({key:`candidate/setting/${c.id}/1`,profile:"setting",caseId:c.id,role:c.role,revision:c.revision,
    status:"incomplete",tokens:null,elapsedMs:1,detected:null,strict:null,controlFlag:null,judgments:[]}));
  const candidate={freeze:"freeze",baseline:"base",worker:"build",settings:[{id:"setting",...summarize(trials)}],trials};
  assert.doesNotThrow(()=>verifyCandidateExport(plan,"freeze","base",candidate));
  assert.throws(()=>verifyCandidateExport(plan,"freeze","base",{...candidate,trials:[trials[0],trials[0]]}),/attempt/);
  assert.throws(()=>verifyCandidateExport(plan,"freeze","base",{...candidate,settings:[{...candidate.settings[0],detected:0}]}),/summary/);
});
