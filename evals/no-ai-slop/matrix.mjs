import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { corpus, profiles, refs, pin, digest, classify, makeFixture, sha } from "./assessment.mjs";
import { accountRuntime, verifyEndpoint } from "../benchmark/probe.mjs";
import { getSupportedThinkingLevels } from "@earendil-works/pi-ai/models";

process.umask(0o077);
const [action,location,...extra] = process.argv.slice(2);
assert(location && !extra.length,"Usage: node evals/no-ai-slop/matrix.mjs freeze|base|candidate PRIVATE_ROOT");
const root=resolve(location), here=import.meta.dirname;
const read=p=>JSON.parse(readFileSync(p,"utf8"));
const write=(p,v)=>writeFileSync(p,JSON.stringify(v,null,2)+"\n",{flag:"wx",mode:0o600});
const hash=p=>sha(readFileSync(p));
const git=args=>execFileSync("git",args,{encoding:"utf8"}).trim();
const pkg=side=>join(root,side,"install/node_modules/code-crawler");
const freezeFile=join(here,"freeze.json"), baselineFile=join(here,"baseline.json");
const paths=["assessment.mjs","corpus.json","rubric.md","judge.md","matrix.mjs","prepare.sh"];
const sdkNames=["pi-durable","pi-coding-agent","pi-ai"];
function installed(side) {
  const dir=pkg(side), deps=join(root,side,"install/node_modules");
  const files=readdirSync(join(dir,"dist"),{recursive:true,withFileTypes:true}).filter(e=>e.isFile())
    .map(e=>join(e.parentPath,e.name).slice(dir.length+1)).sort();
  return {ref:refs[side],tarSha256:hash(join(root,side,"code-crawler-0.1.0.tgz")),
    distSha256:sha(JSON.stringify(files.map(p=>[p,hash(join(dir,p))]))),
    sdk:Object.fromEntries(sdkNames.map(n=>[n,read(join(deps,"@earendil-works",n,"package.json")).version])),
    lock:hash(join(root,side,"source/package-lock.json"))};
}
function inputs() {
  return {files:Object.fromEntries(paths.map(p=>[p,hash(join(here,p))])),fixtureHelper:hash(join(here,"../fixture.ts")),
    runtime:{node:process.version,git:git(["--version"]),platform:process.platform,arch:process.arch},
    pin,entry:"skills/no-ai-slop/SKILL.md",skillDigest:hash(join(root,"SKILL.md")),
    base:installed("base"),candidate:installed("candidate"),profiles,cases:corpus.cases.map(unit=>{
      const fixture=makeFixture(unit);
      try {return {id:unit.id,pair:unit.pair,role:unit.role,eligible:unit.eligible,revision:fixture.revision,
        blobs:git(["-C",fixture.directory,"ls-tree","-r","HEAD"]).split("\n").map(line=>{
          const [meta,path]=line.split("\t");return {path,oid:meta.split(" ")[2]};})};}
      finally {fixture.close();}
    })};
}
const key=(side,p,u)=>[side,p.id,u.id,"1"].join("/");
const receipt=(side,p,u)=>join(root,"attempts",key(side,p,u),"record.json");
async function observe(side,profile,unit,revision,startWorker) {
  const file=receipt(side,profile,unit), dir=join(file,"..");
  if(existsSync(file)) return; // resume only untouched cells
  mkdirSync(join(dir,".."),{recursive:true});
  mkdirSync(dir); // never overwrite or silently retry an interrupted first attempt
  const fixture=makeFixture(unit);
  let worker;
  try {
    assert.equal(fixture.revision,revision);
    write(join(dir,"start.json"),{key:key(side,profile,unit),revision,profile,at:new Date().toISOString(),freeze:hash(freezeFile)});
    mkdirSync(join(dir,".pi"));
    write(join(dir,".pi/settings.json"),{defaultProvider:profile.provider,defaultModel:profile.model,
      modelThinkingLevels:{[`${profile.provider}/${profile.model}`]:profile.requestedEffort}});
    // Same service from each installed tarball. [] isolates private checks and avoids running unrelated pi-review.
    worker=await startWorker(join(dir,"worker.sqlite"),0,[]);
    async function api(endpoint,method="GET",body) {
      const res=await fetch(`${worker.url}/v1/${endpoint}`,{method,...(body?{headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{})});
      return {status:res.status,data:await res.json()};
    }
    const install=await api("skills","POST",{id:"no-ai-slop",source:join(root,"upstream.git"),ref:pin,entry:"skills/no-ai-slop/SKILL.md"});
    if(side==="candidate") {assert.equal(install.status,200);assert.equal(install.data.pin,pin);assert.equal(install.data.digest,digest);}
    const registration=await api("repositories","POST",{directory:fixture.directory});
    assert.equal(registration.status,200);
    const watch=(await api("watches")).data.find(w=>w.repo===registration.data.id);
    const job=watch.current.find(j=>j.checkId===corpus.check);
    assert(job?.lastRun && watch.head === revision);
    const run=(await api("check-runs/"+job.lastRun)).data;
    const findings=(await api("findings?run="+job.lastRun)).data;
    const inv=join(dir,"investigations");
    const row={key:key(side,profile,unit),freeze:hash(freezeFile),started:read(join(dir,"start.json")).at,ended:new Date().toISOString(),
      revision,profile,installStatus:install.status,install:install.data,attempts:job.attempts,
      investigations:existsSync(inv)?readdirSync(inv).filter(f=>f.endsWith(".sqlite")).length:0,run,findings};
    write(file,row);
  } finally {try {await worker?.close();} finally {fixture.close();}}
}
async function main() {
  if(action==="candidate") assert(existsSync(join(root,"review-go.json")) && existsSync(baselineFile),"Requires reviewed baseline and pins before candidate inference");
  assert(["freeze","base","candidate"].includes(action));
  const plan=inputs(); assert.equal(plan.skillDigest,digest);
  if(action==="freeze") {write(freezeFile,plan);return;}
  assert.deepEqual(plan,read(freezeFile),"Inputs differ from freeze");
  assert.equal(git(["status","--porcelain","--",...paths.map(p=>"evals/no-ai-slop/"+p),"evals/no-ai-slop/freeze.json"]),"","Commit the frozen inputs first");
  if(action==="candidate") {
    const go=read(join(root,"review-go.json"));
    assert.equal(go.verdict,"GO"); assert.equal(go.freeze,hash(freezeFile)); assert.equal(go.baseline,hash(baselineFile));
    const baselines=read(baselineFile);
    assert.equal(baselines.cells.length,profiles.length*corpus.cases.length);
    for (const cell of baselines.cells) assert.equal(hash(join(root,"attempts",cell.key,"record.json")),cell.receipt);
  }
  const runtime=await accountRuntime();
  const attested=[];
  for(const p of profiles) {
    const model=runtime.getModel(p.provider,p.model);verifyEndpoint(model);assert(getSupportedThinkingLevels(model).includes(p.requestedEffort));
    attested.push({id:p.id,api:model.api,baseUrl:model.baseUrl,configuredProvider:model.provider,configuredModel:model.id,
      selectedThinkingLevel:p.requestedEffort,supportedThinkingLevels:getSupportedThinkingLevels(model)});
  }
  await runtime.settleCredentialWrites();
  const attestation={authType:"oauth",overrideApiKeys:false,profiles:attested};
  const attestationFile=join(root,action+"-selection.json");
  if(existsSync(attestationFile)) assert.deepEqual(read(attestationFile),attestation); else write(attestationFile,attestation);
  const {startWorker}=await import(pathToFileURL(join(pkg(action),"dist/apps/worker/service.js")).href);
  const queue=corpus.cases.flatMap((unit,i)=>profiles.map(p=>({p,unit,revision:plan.cases[i].revision})));
  async function next() {
    while(queue.length) {
      const {p,unit,revision}=queue.shift();
      await observe(action,p,unit,revision,startWorker);
    }
  }
  const completed=await Promise.allSettled(Array.from({length:4},next));
  for(const r of completed) if(r.status==="rejected") throw r.reason;
  if(action==="base") {
    const cells=profiles.flatMap(p=>corpus.cases.map((unit,i)=>{
      const file=receipt(action,p,unit),row=read(file),metrics=classify(row,unit,p,plan.cases[i].revision);
      return {key:row.key,revision:row.revision,receipt:hash(file),runId:row.run.id,checkVersion:row.run.checkVersion,
        workerStatus:row.run.status,installHttp:row.installStatus,diagnostics:row.run.diagnostics,
        savedAttempts:row.attempts,investigations:row.investigations,observedRoute:null,quality:null,...metrics};
    }));
    write(baselineFile,{chronology:"Retrospective replay after PR #1 was implemented",freeze:hash(freezeFile),attestation,cells});
  }
  console.log(`${action}: ${profiles.length} settings × ${corpus.cases.length} committed fixtures`);
}
await main();
