import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { sha, profiles, makeFixture, classify, strictSupport, blindPacket, summarize } from "./assessment.mjs";

const corpus = JSON.parse(readFileSync(new URL("./corpus.json", import.meta.url)));
const unit = corpus.cases.find(c => c.id === "log-a");
const profile = { id: "gpt-6.1-terra-none", model: "gpt-6.1-terra", effort: "none", requestedEffort: "off", provider: "openai-codex" };
const pin = "000650b156983f5159695b441477f4e63b25dc85", digest = "992b365f51a2f62cf4c1c5ed22049a9ee551dfea677550c1a72b371c0ceadd62";
const text = unit.files["README.md"].trimEnd().split("\n"), revision = "f".repeat(40);
const cite = (start,end) => ({revision,path:"README.md",start,end,role:"passage",excerpt:text.slice(start-1,end).join("\n")});
const finding = {key:"do-not-expose",summary:"It restates the same instruction.",tags:["redundant recap"],
  claim:{kind:"repetition",subject:{path:"README.md",symbol:"Wash log"}},evidence:[cite(3,3),cite(4,4)]};
const turn = {provider:profile.provider,model:profile.model,requestedEffort:"off",effort:"none",responseModel:null,tokens:null};
const run = {id:"do-not-expose",revision,check:"docs-voice",status:"completed",diagnostics:[],examined:[{path:"README.md"}],eligibleFiles:1,
  elapsedMs:2, skill:{...corpus.activation,pin,digest,model:"openai-codex/gpt-6.1-terra",effort:"off"},agent:{turns:[turn]}};
const row = {run,findings:[finding],installStatus:200,investigations:1,attempts:1};
const judge = r => classify(r,unit,profile,revision);
test("the freeze includes only the 16 approved distinct profiles and reproducible matched source trees",()=>{
  assert.equal(new Set(profiles.map(p=>p.id)).size,16);
  assert.deepEqual(profiles.find(p=>p.id===profile.id),profile);
  const a=makeFixture(unit),b=makeFixture(unit);
  try {assert.equal(a.revision,b.revision); assert.equal(sha(readFileSync(a.directory+"/.code-crawler.json")),sha(readFileSync(b.directory+"/.code-crawler.json")));}
  finally {a.close();b.close();}
});
test("unavailable is not quiet, routes verify every turn, partial/missing data is not zero",()=>{
  assert.equal(judge(row).status,"graded"); assert.equal(judge(row).tokens,null);
  assert.equal(judge({...row,run:{...run,agent:{turns:[{...turn,tokens:0}]}}}).tokens,0);
  assert.equal(judge({...row,run:{...run,examined:[]}}).status,"coverage-incomplete");
  assert.equal(judge({...row,run:{...run,agent:{turns:[turn,{...turn,effort:"low"}]}}}).status,"route-unverified");
  const historical={...row,installStatus:404,investigations:0,run:{...run,agent:undefined,skill:undefined,status:"incomplete",
    diagnostics:["Configured check folder or module unavailable"],checkVersion:"unavailable:Configured check folder or module unavailable"},findings:[]};
  assert.equal(judge(historical).status,"skill-unavailable"); assert.equal(judge(historical).tokens,null);
  assert.notEqual(judge({...historical,investigations:1}).status,"skill-unavailable");
});
test("accept split and joint anchors; reject a missing unit, extra source, forged excerpt or wrong SHA",()=>{
  for(const spans of [[cite(3,4)],finding.evidence]) assert.ok(strictSupport(unit,revision,spans));
  for(const spans of [[cite(4,4)],[cite(1,4)],[{...cite(3,4),excerpt:"forged"}],[{...cite(3,4),revision:"wrong"}],[]])
    assert.equal(strictSupport(unit,revision,spans),false);
});
test("anonymous packets never contain observation IDs, route, timing, counters or excluded files",()=>{
  const tray=corpus.cases.find(c=>c.id==="tray-b");
  const packet=blindPacket(tray,finding); const encoded=JSON.stringify(packet);
  for(const hidden of ["do-not-expose","gpt-6.1-terra","docs/archive","sales/trays","elapsedMs","tokens"]) assert.ok(!encoded.includes(hidden));
  assert.ok(encoded.includes("restates the same instruction")); assert.ok(encoded.includes("Brass catch"));
});
test("a wholly unsupported profile has missing quality/rate, no-scope cannot enter control denominator",()=>{
  const result=summarize([{role:"positive",status:"skill-unavailable",tokens:null,elapsedMs:1},{role:"no-scope",status:"no-scope",tokens:null,elapsedMs:1}]);
  assert.equal(result.detected,null); assert.equal(result.flaggedControls,null); assert.equal(result.tokenSum,null); assert.equal(result.controlDenominator,0);
});
