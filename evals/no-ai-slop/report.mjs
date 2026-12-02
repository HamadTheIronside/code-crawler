import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { corpus, profiles, refs, sha, digest, classify, blindPacket, summarize } from "./assessment.mjs";
import { checkedDecision, packetId, scoreFindings } from "./results.mjs";
import { accountRuntime, verifyEndpoint } from "../benchmark/probe.mjs";

process.umask(0o077);
const [action,folder]=process.argv.slice(2);
assert(folder && ["blind","judge","export"].includes(action),"Use blind|judge|export PRIVATE_ROOT");
const root=resolve(folder), here=import.meta.dirname;
const read=p=>JSON.parse(readFileSync(p,"utf8"));
const write=(p,v)=>writeFileSync(p,JSON.stringify(v,null,2)+"\n",{flag:"wx",mode:0o600});
const hash=p=>sha(readFileSync(p));
const freezeHash=hash(join(here,"freeze.json")), plan=read(join(here,"freeze.json"));
const blindDir=join(root,"blind"), decisionsDir=join(root,"decisions");
function collect() {
  return profiles.flatMap(profile=>corpus.cases.map((unit,i)=>{
    const revision=plan.cases[i].revision,key=["candidate",profile.id,unit.id,"1"].join("/");
    const path=join(root,"attempts",key,"record.json"),raw=read(path);
    assert.equal(raw.key,key);assert.deepEqual(raw.profile,profile);assert.equal(raw.freeze,freezeHash);
    assert.equal(raw.revision,revision);
    return {profile,unit,revision,key,raw,receipt:hash(path),metrics:classify(raw,unit,profile,revision)};
  }));
}
function packets() {
  const packets=new Map();
  for(const {unit,raw,metrics} of collect()) if(metrics.status==="graded") for(const f of raw.findings) {
    const packet=blindPacket(unit,f);
    assert(!/gpt-6|openai-codex|thinkingLevel|attemptKey|requestedEffort/i.test(JSON.stringify(packet)),
      "Finding content may reveal a setting. Quarantine for redaction before blind review.");
    packets.set(packetId(unit,f),packet);
  }
  mkdirSync(blindDir,{recursive:true});
  for(const [id,packet] of packets) {
    const path=join(blindDir,id+".json");
    if(existsSync(path)) assert.deepEqual(read(path),packet); else write(path,packet);
  }
  console.log(`${packets.size} distinct anonymous packets`);
}
async function judge() {
  // Only the packet, frozen judge instructions and skill bytes reach this
  // tool-less reviewer. The transport receives no profile or join key.
  const system=readFileSync(join(here,"judge.md"),"utf8"),skill=readFileSync(join(root,"SKILL.md"),"utf8");
  assert.equal(sha(skill),digest);assert.equal(sha(system),plan.files["judge.md"]);
  const runtime=await accountRuntime(), model=runtime.getModel("openai-codex","gpt-6.2-sol");
  verifyEndpoint(model);
  mkdirSync(decisionsDir,{recursive:true});
  const queue=readdirSync(blindDir).filter(n=>n.endsWith(".json")).sort();
  async function next() {
    while(queue.length) {
      const name=queue.shift(),out=join(decisionsDir,name);
      if(existsSync(out)) continue;
      const packet=read(join(blindDir,name));assert.equal(sha(JSON.stringify(packet))+".json",name);
      let payloadVerified=false;
      const raw=await runtime.completeSimple(model,{systemPrompt:system+"\n\nPinned skill:\n"+skill,
        messages:[{role:"user",timestamp:Date.now(),content:JSON.stringify(packet)}]},{
        reasoning:"high",onPayload(body) {
          assert.equal(body.model,model.id);assert.equal(body.reasoning?.effort,"high");
          assert(!body.tools?.length,"Adjudicator must have no tools");payloadVerified=true;
        }});
      const traceDir=join(root,"judge-attempts",name.slice(0,-5));
      mkdirSync(traceDir,{recursive:true});
      write(join(traceDir,randomUUID()+".json"),raw);
      let decision;
      if(payloadVerified && raw.stopReason==="stop" && raw.model===model.id && raw.provider==="openai-codex" &&
          (!raw.responseModel || raw.responseModel===model.id)) {
        const reply=raw.content.filter(c=>c.type==="text").map(c=>c.text).join("").trim().replace(/^```(?:json)?\s*|\s*```$/g,"");
        try {decision=checkedDecision(JSON.parse(reply),!!packet.criterion);} catch { /* Invalid output remains pending. */ }
      }
      write(out,{packet:name.slice(0,-5),admitted:!!decision,decision:decision ??
        {verdict:"uncertain",authorshipGuess:false,reason:"No admissible blind decision; unresolved."}});
    }
  }
  try {await Promise.all(Array.from({length:4},next));}
  finally {await runtime.settleCredentialWrites();}
}
function publish() {
  const decisions=new Map(readdirSync(decisionsDir).map(n=>{const d=read(join(decisionsDir,n));return [d.packet,d.decision];}));
  const observations=collect();
  const trials=observations.map(({profile,unit,revision,key,raw,receipt,metrics})=>{
    const turns=raw.run.agent?.turns??[];
    const routes=[...new Set(turns.map(t=>JSON.stringify([t.provider,t.model,t.requestedEffort,t.effort,t.responseModel])))].map(s=>JSON.parse(s));
    return {key,profile:profile.id,caseId:unit.id,role:unit.role,revision,receipt,workerStatus:raw.run.status,
      routes,turns:turns.length,investigations:raw.investigations,examined:raw.run.examined.map(e=>e.path),
      findingCount:raw.findings.length,...metrics,...scoreFindings(unit,revision,raw.findings,metrics.status,decisions)};
  });
  const settings=profiles.map(p=>({id:p.id,...summarize(trials.filter(t=>t.profile===p.id))}));
  write(join(here,"candidate.json"),{freeze:freezeHash,baseline:hash(join(here,"baseline.json")),
    worker:refs.candidate,adjudication:{provider:"openai-codex",model:"gpt-6.2-sol",effort:"high",
      prompt:plan.files["judge.md"],uniquePackets:decisions.size,tools:[],excludedFromInvestigatorUsage:true},settings,trials});
  console.log(JSON.stringify(settings,null,2));
}
if(action==="blind") packets();
if(action==="judge") await judge();
if(action==="export") publish();
