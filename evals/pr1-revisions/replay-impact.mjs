import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual as same } from "node:util";
import { corpus, makeFixture, strictSupport } from "../no-ai-slop/assessment.mjs";
import { packetId, scoreFindings } from "../no-ai-slop/results.mjs";
import { compareFeedback, compareFindings, stableFeedback } from "./submission-comparison.mjs";
import { entries, replaySkill, toolResults, toolTurns, withRecordedPeer } from "./replay-peer.mjs";

process.umask(0o077);
const args = process.argv.slice(2);
assert(args.length === 5, "Usage: node replay-impact.mjs HISTORICAL_ROOT PRIVATE_MANIFEST OLD_DIST NEW_DIST NEW_PRIVATE_OUTPUT");
const [historical,manifestPath,oldDist,newDist,out] = args.map(p => resolve(p));
const hash = data => createHash("sha256").update(data).digest("hex");
const hashFile = path => hash(readFileSync(path));
const json = path => JSON.parse(readFileSync(path));
const save = (path,value) => writeFileSync(path,JSON.stringify(value,null,2)+"\n",{flag:"wx",mode:0o600});
assert.equal(hashFile(manifestPath),"3ba43917ec14949a46799ca5becd83b60c3430d785b754839b840b147cdedd63");
const published = new URL("../no-ai-slop/candidate.json",import.meta.url);
assert.equal(hashFile(published),"2cae7d40e414337773e3a0ec43170f17622a46c99ee63f02836c72e1334fabe0");
const {trials} = json(published), manifest = json(manifestPath);
assert.equal(manifest.length,208); assert.equal(trials.length,208);
const skillText = readFileSync(join(historical,"SKILL.md"),"utf8");
assert(!existsSync(out),"Keep each replay and its private receipt set separate");
mkdirSync(out,{mode:0o700});
const agentDir = join(out,"scripted-pi");
mkdirSync(agentDir); process.env.PI_CODING_AGENT_DIR = agentDir; process.env.PI_OFFLINE = "1";
const load = async dist => {
  const module = path => import(pathToFileURL(join(dist,path)).href);
  return {piSkillCheck:(await module("packages/agent/inspect.js")).piSkillCheck,
    definition:(await module("packages/checks/skills/definition.js")).definition,
    snapshot:(await module("packages/git/snapshot.js")).snapshot,
    openStore:(await module("packages/core/store.js")).openStore,
    startWorker:(await module("apps/worker/service.js")).startWorker,
    issues:await module("packages/core/issues.js")};
};
const before = await load(oldDist), after = await load(newDist);

// Keep all historical data and jobs. Relocate the two filesystem paths on a
// SQLite backup and add a real operator tag before starting the new worker.
// The scripted profile is a distinct check version at the same actual SHA, so
// the normal monitor schedules a recheck rather than returning the old cached run.
async function recheck({raw,unit,state,calls,originalDir,expectedKey}) {
  const repo = raw.run.repo, check = raw.run.check, file = join(state,"worker.sqlite");
  const original = new DatabaseSync(join(originalDir,"worker.sqlite"),{readOnly:true});
  try { await backup(original,file); } finally { original.close(); }
  const fixture = makeFixture(unit);
  try {
    assert.equal(fixture.revision,raw.revision);
    const retained = join(state,"repos",repo);
    cpSync(join(originalDir,"repos",repo),retained,{recursive:true});
    const db = after.openStore(file);
    let historicalIssue;
    try {
      db.prepare("UPDATE repositories SET directory=? WHERE id=?").run(retained,repo);
      db.prepare("UPDATE watches SET source=? WHERE repo=?").run(fixture.directory,repo);
      const [issue] = after.issues.listIssues(db,repo,null,null);
      assert(issue && issue.finding.key === raw.findings[0].key && issue.lastRun === raw.run.id);
      assert(after.issues.editTag(db,repo,issue.id,"add","identity-replay-operator-tag"));
      historicalIssue = after.issues.listIssues(db,repo,null,null)[0];
    } finally { db.close(); }
    return await withRecordedPeer({state,agentDir,calls}, async () => {
      let updated;
      const proof = {};
      for (const phase of ["after","restart"]) {
        const worker = await after.startWorker(file,0,[],false);
        const api = async (path,body) => {
          const response = await fetch(worker.url+"/v1/"+path,body && {
            method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
          assert(response.ok,"Historical recheck API failed"); return response.json();
        };
        try {
          await api("repositories",{directory:fixture.directory});
          const issues = await api("issues?repo="+repo);
          assert.equal(issues.length,1,"Historical issue duplicated or missing");
          const issue = issues[0];
          assert.equal(issue.id,historicalIssue.id);
          assert.equal(issue.status,historicalIssue.status); assert.equal(issue.status,"open");
          assert.deepEqual(issue.finding.tags,historicalIssue.finding.tags);
          assert.notEqual(issue.lastRun,raw.run.id);
          if (updated) assert.equal(issue.lastRun,updated); updated = issue.lastRun;
          assert.deepEqual(await api("check-runs/"+raw.run.id),raw.run);
          assert.deepEqual(await api("findings?run="+raw.run.id),raw.findings);
          const current = (await api("watches"))[0].current.find(j => j.checkId === check);
          assert.equal(current.lastRun,updated); assert.equal(current.attempts,1);
          const run = await api("check-runs/"+updated);
          assert.equal(run.status,"completed"); assert.equal(run.revision,raw.revision);
          const [finding] = await api("findings?run="+updated);
          const {key,...data} = finding, {key:oldKey,...oldData} = raw.findings[0];
          assert(same(data,oldData),"Recheck changed evidence");
          assert.equal(issue.finding.key,key);
          assert.equal(key,oldKey,"The unambiguous historical issue lost its persisted key");
          proof[phase] = {issueId:issue.id,persistedKey:key,rawCandidateKey:expectedKey,oldKey,
            lastRun:issue.lastRun,tags:issue.finding.tags,status:issue.status,historicalRun:raw.run.id};
        } finally { await worker.close(); }
      }
      return {historical:{id:historicalIssue.id,key:historicalIssue.finding.key,tags:historicalIssue.finding.tags,
        status:historicalIssue.status,lastRun:historicalIssue.lastRun},...proof};
    });
  } finally { fixture.close(); }
}

for (const [i,t] of trials.entries()) {
  const m = manifest[i], unit = corpus.cases.find(c => c.id === t.caseId);
  const dir = join(historical,"attempts",t.key), dest = join(out,t.profile,t.caseId);
  mkdirSync(dest,{recursive:true});
  assert.equal(t.key,m.cell); assert.equal(t.receipt,m.receipt);
  assert.equal(hashFile(join(dir,"record.json")),m.receipt);
  assert.equal(hashFile(join(dir,"worker.sqlite")),m.worker);
  const raw = json(join(dir,"record.json"));
  const receipt = {cell:t.key,originalReceipt:t.receipt,originalScore:{status:t.status,detected:t.detected,
    strict:t.strict,controlFlag:t.controlFlag},extraFacts:m.extraFacts ?? null};
  if (!t.investigations) {
    assert.equal(t.status,"no-scope"); assert.equal(raw.run.agent.requests,0);
    save(join(dest,"comparison.json"),{...receipt,outcome:"no-submission"}); continue;
  }
  const originalFile = readdirSync(join(dir,"investigations")).filter(p => p.endsWith(".sqlite"));
  assert.equal(originalFile.length,1);
  const file = join(dir,"investigations",originalFile[0]); assert.equal(hashFile(file),m.database);
  const messages = entries(file), calls = toolTurns(messages), responses = toolResults(messages);
  const submit = calls.flat().filter(c => c.name === "submit_review");
  assert.equal(submit.length,1); assert.equal(submit[0].arguments.findings.length,t.findingCount);
  assert(responses.every(r => !r.isError)); assert.equal(responses.at(-1).toolName,"submit_review");
  const comparisons = [];
  for (const [side,build] of [["before",before],["after",after]]) {
    const tree = build.snapshot(join(dir,"repos",raw.run.repo),raw.revision);
    const scope = build.definition(raw.run.check,corpus.activation,tree,() => ({text:skillText,pin:raw.run.skill.pin}));
    assert.equal(scope.receipt.digest,raw.run.skill.digest);
    const r = await replaySkill({scope,tree,state:join(dest,side),agentDir,calls,piSkillCheck:build.piSkillCheck});
    save(join(dest,side+".json"),r);
    assert(!r.extraTurn && same(r.calls,calls),"The recorded call sequence changed");
    compareFeedback(responses,r.responses);
    assert.equal(r.inspection.status,raw.run.status);
    assert.deepEqual(r.inspection.diagnostics,raw.run.diagnostics);
    assert.deepEqual(r.inspection.examined,raw.run.examined);
    assert.equal(r.inspection.eligibleFiles,raw.run.eligibleFiles);
    const keyOutcome = compareFindings(raw.findings,r.inspection.findings);
    if (side === "before") assert.notEqual(keyOutcome,"changed");
    if (t.strict) assert(strictSupport(unit,raw.revision,r.inspection.findings[0].evidence));
    const decisions = new Map(raw.findings.map(f => {
      const id = packetId(unit,f);
      return [id,json(join(historical,"decisions",id+".json")).decision];
    }));
    const score = scoreFindings(unit,raw.revision,r.inspection.findings,t.status,decisions);
    for (const [field,value] of Object.entries(score)) assert(same(t[field],value),"Frozen score changed");
    const withoutKey = ({key,...fields}) => fields;
    comparisons.push({keyOutcome,key:r.inspection.findings[0]?.key ?? null,prompt:r.promptDigest,
      observationBytesEqual:JSON.stringify(raw.findings.map(withoutKey))===JSON.stringify(r.inspection.findings.map(withoutKey)),
      feedbackBytesEqual:JSON.stringify(stableFeedback(responses))===JSON.stringify(stableFeedback(r.responses))});
  }
  assert.equal(comparisons[0].prompt,comparisons[1].prompt,"Ordinary instructions or tool declarations changed");
  const outcome = comparisons[1].keyOutcome;
  const proof = {...receipt,submit:m.submit,readSet:m.trustedReads,comparisons,outcome};
  if (outcome === "changed") {
    const state = join(dest,"history");
    mkdirSync(state);
    proof.recheck = await recheck({raw,unit,state,calls,originalDir:dir,expectedKey:comparisons[1].key});
    assert(!proof.recheck.extraTurn);
  }
  save(join(dest,"comparison.json"),proof);
}
console.log("Verified the frozen population; per-cell receipts are private.");
