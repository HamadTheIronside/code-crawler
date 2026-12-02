import assert from "node:assert/strict";
import test from "node:test";
import { scoreFindings, packetId, checkedDecision, publicEvidence } from "./results.mjs";
import { corpus } from "./assessment.mjs";
const u=corpus.cases.find(c=>c.id==="gasket-a"),rev="d".repeat(40);
const citation={role:"source",path:"README.md",revision:rev,start:3,end:3,excerpt:u.files["README.md"].split("\n")[2]};
const f={key:"private-key",claim:{kind:"untraceable source",subject:{path:"README.md",symbol:"Gasket test"}},
  tags:[],summary:"The reports are unnamed.",evidence:[citation]};
const other={...f,key:"another",summary:"It invokes reports that cannot be identified."};
function decisions(pairs) {return new Map(pairs.map(([finding,verdict])=>[packetId(u,finding),{verdict,authorshipGuess:false,reason:"Context at line 3."}]));}
test("one hit per target, exact support separate; uncertainty stays pending and ineligible rows never earn a miss",()=>{
  assert.equal(scoreFindings(u,rev,[f],"coverage-incomplete",new Map()).detected,null);
  const pending=scoreFindings(u,rev,[f],"graded",decisions([[f,"uncertain"]]));
  assert.equal(pending.detected,null);assert.equal(pending.strict,null);
  const double=scoreFindings(u,rev,[f,other],"graded",decisions([[f,"target"],[other,"target"]]));
  assert.equal(double.detected,true); assert.equal(double.strict,true);assert.equal(double.duplicates,1);
  const extra={...f,evidence:[citation,{...citation,start:1,end:1,excerpt:"# Gasket test"}]};
  assert.equal(scoreFindings(u,rev,[extra],"graded",decisions([[extra,"target"]])).strict,false);
  assert.throws(()=>scoreFindings(u,rev,[f],"graded",new Map()),/missing blind decision/i);
});
test("clean-control flag is independent of whether the finding is unexpected but valid",()=>{
  const c=corpus.cases.find(c=>c.id==="gasket-b");
  const d=new Map([[packetId(c,f),{verdict:"other-valid",authorshipGuess:false,reason:"Separate issue."}]]);
  assert.equal(scoreFindings(c,rev,[f],"graded",d).controlFlag,true);
  assert.equal(scoreFindings(c,rev,[],"graded",d).controlFlag,false);
  assert.equal(scoreFindings(c,rev,[],"route-unverified",d).controlFlag,null);
  assert.throws(()=>checkedDecision({verdict:"target",authorshipGuess:false,reason:"Incorrect outcome"},false),/control/i);
});
test("public evidence explains exact support with fixture ranges and blind reasons, without raw findings or private locations",()=>{
  const raw={...f,key:"private/raw/id",summary:"must not publish raw",privatePath:"/non-fixture/data"};
  const output=publicEvidence(u,raw,{verdict:"target",authorshipGuess:false,reason:"The gasket comparison cites unnamed reports."});
  assert.deepEqual(output.citations,[{path:"README.md",start:3,end:3}]);
  assert.match(output.assessment,/gasket comparison/);
  assert.doesNotMatch(JSON.stringify(output),/private\/raw|non-fixture|must not publish/);
});
test("the public trial contains no private blind join key",()=>{
  const scored=scoreFindings(u,rev,[f],"graded",decisions([[f,"target"]]));
  assert.equal(scored.detected,true);
  assert.equal(scored.judgments[0].verdict,"target");
  assert.equal(Object.hasOwn(scored.judgments[0],"packet"),false);
  assert.ok(!JSON.stringify(scored).includes(packetId(u,f)));
});
