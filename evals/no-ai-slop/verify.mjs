import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { sha, summarize } from "./assessment.mjs";

export function verifyCandidateExport(plan,freeze,baseline,result) {
  assert.equal(result.worker,plan.candidate.ref);
  assert.equal(result.freeze,freeze);
  assert.equal(result.baseline,baseline);
  const keys=new Set(result.trials.map(t=>t.key));
  assert.equal(keys.size,plan.profiles.length*plan.cases.length,"Missing or duplicate first attempt");
  assert.equal(keys.size,result.trials.length,"Duplicate first attempt");
  assert.equal(result.settings.length,plan.profiles.length);
  for(const p of plan.profiles) {
    const trials=result.trials.filter(t=>t.profile===p.id);
    for(const c of plan.cases) {
      const t=trials.find(t=>t.key===`candidate/${p.id}/${c.id}/1`);
      assert(t && c.revision===t.revision && c.role===t.role && c.id===t.caseId,"Mismatched first attempt");
      if(t.status!=="graded") {
        assert.deepEqual([t.detected,t.strict,t.controlFlag],[null,null,null],"Ungraded cell has quality credit");
      } else if(t.role==="control") {
        assert.equal(t.controlFlag,t.findingCount>0);
      } else {
        assert(t.role==="positive");
        const target=t.judgments.filter(j=>j.verdict==="target");
        const pending=t.judgments.some(j=>j.verdict==="uncertain");
        assert.equal(t.detected,target.length>0 || (pending?null:false));
        assert.equal(t.strict,target.some(j=>j.strict) || (t.detected===null?null:false));
      }
    }
    assert.deepEqual(result.settings.find(s=>s.id===p.id),{id:p.id,...summarize(trials)},"Per-setting summary disagrees with cells");
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const json=name=>readFileSync(new URL(name,import.meta.url));
  const freeze=json("freeze.json"),baseline=json("baseline.json"),plan=JSON.parse(freeze);
  const historical=JSON.parse(baseline),candidate=JSON.parse(json("candidate.json"));
  assert.equal(historical.freeze,sha(freeze));
  assert.equal(historical.cells.length,plan.profiles.length*plan.cases.length);
  for(const profile of plan.profiles) for(const unit of plan.cases) {
    const row=historical.cells.find(c=>c.key===`base/${profile.id}/${unit.id}/1`);
    assert(row && row.revision===unit.revision && row.savedAttempts===1);
    if(row.status==="skill-unavailable") {
      assert.equal(row.installHttp,404);
      assert.equal(row.workerStatus,"incomplete");
      assert.equal(row.quality,null);
      assert.equal(row.observedRoute,null);
      assert.equal(row.tokens,null);
      assert.equal(row.investigations,0);
    }
  }
  verifyCandidateExport(plan,sha(freeze),sha(baseline),candidate);
  console.log(`Verified ${historical.cells.length} historical receipts and ${candidate.trials.length} candidate cells from the public exports.`);
}
