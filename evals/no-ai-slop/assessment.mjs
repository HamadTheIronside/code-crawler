import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { isDeepStrictEqual as equal } from "node:util";
import { prepareFixture } from "../fixture.ts";

export const corpus = JSON.parse(readFileSync(new URL("./corpus.json",import.meta.url)));
export const refs = {base:"7122f005cfbb8660b632200410578b31204bde72",candidate:"d138d702ab149c613aa60bd41f9fa0c9e31bebd6"};
export const pin = "000650b156983f5159695b441477f4e63b25dc85";
export const digest = "992b365f51a2f62cf4c1c5ed22049a9ee551dfea677550c1a72b371c0ceadd62";
export const profiles = ["gpt-6.2-astra","gpt-6.1-terra","gpt-6.2-sol"].flatMap(model => {
  const efforts = ["low","medium","high","xhigh","max"];
  if (model === "gpt-6.1-terra") efforts.unshift("none");
  return efforts.map(effort => ({ id:`${model}-${effort}`,model,effort,
    requestedEffort:effort === "none" ? "off" : effort, provider:"openai-codex" }));
});
export const sha = bytes => createHash("sha256").update(bytes).digest("hex");
export function makeFixture(unit) {
  const stage = mkdtempSync(join(tmpdir(),"prose-input-"));
  try {
    for (const [path,text] of Object.entries(unit.files)) {
      mkdirSync(dirname(join(stage,path)),{recursive:true}); writeFileSync(join(stage,path),text);
    }
    writeFileSync(join(stage,".code-crawler.json"),JSON.stringify({checks:{[corpus.check]:corpus.activation}},null,2)+"\n");
    return prepareFixture(stage);
  } finally { rmSync(stage,{recursive:true,force:true}); }
}
function validSpan(unit, revision, c) {
  if (!unit.eligible.includes(c.path) || c.revision !== revision || !Number.isInteger(c.start) || !Number.isInteger(c.end)) return false;
  const lines=unit.files[c.path].replace(/\n$/,"").split("\n");
  return c.start >= 1 && c.end >= c.start && c.end <= lines.length && c.excerpt === lines.slice(c.start-1,c.end).join("\n");
}
export function strictSupport(unit, revision, spans) {
  if (!unit.issue || !spans.length) return false;
  const {path,allowed,anchors}=unit.issue;
  if (!spans.every(c=>validSpan(unit,revision,c) && c.path === path && allowed.some(([lo,hi])=>c.start >= lo && c.end <= hi))) return false;
  return anchors.every(([lo,hi])=>{
    for (let i=lo;i<=hi;i++) if (!spans.some(c=>c.start<=i && c.end>=i)) return false;
    return true;
  });
}
export function classify(row,unit,profile,revision) {
  const {run,findings}=row;
  const turns=run?.agent?.turns ?? [], counts=turns.map(t=>t.tokens);
  const tokens=counts.length && counts.every(n=>Number.isSafeInteger(n) && n>=0) ? counts.reduce((a,b)=>a+b,0) : null;
  const result = status => ({status,tokens,elapsedMs:run?.elapsedMs ?? null});
  if (!run || run.revision !== revision || run.check !== corpus.check || row.attempts !== 1) return result("receipt-unverified");
  if (row.installStatus === 404 && row.investigations === 0 && !run.skill && !run.agent && run.status === "incomplete" &&
      run.checkVersion === "unavailable:Configured check folder or module unavailable" && run.diagnostics.includes("Configured check folder or module unavailable") &&
      !findings.length) return result("skill-unavailable");
  const skill=run.skill;
  if (row.installStatus !== 200 || !skill || skill.pin !== pin || skill.digest !== digest ||
      !Object.entries(corpus.activation).every(([k,v])=>equal(v,skill[k])) ||
      skill.model !== `${profile.provider}/${profile.model}` || skill.effort !== profile.requestedEffort) return result("configuration-unverified");
  if (run.status !== "completed") return result(run.executionFailed ? "execution-failed" : "incomplete");
  if (unit.role === "no-scope") {
    return result(run.eligibleFiles === 0 && !run.examined.length && !findings.length && turns.length === 0 &&
      run.agent?.requests === 0 && row.investigations === 0 && run.diagnostics.includes("No committed files match the skill scope") ? "no-scope" : "scope-failure");
  }
  if (run.examined.some(e=>!unit.eligible.includes(e.path)) || findings.some(f=>!unit.eligible.includes(f.claim.subject.path) ||
      f.evidence.some(c=>!unit.eligible.includes(c.path)))) return result("scope-failure");
  if (run.eligibleFiles !== unit.eligible.length || !equal([...new Set(run.examined.map(e=>e.path))].sort(),[...unit.eligible].sort()) ||
      run.diagnostics.length) return result("coverage-incomplete");
  if (row.investigations !== 1 || !turns.length || !turns.every(t=>t.provider === profile.provider && t.model === profile.model &&
      (!t.responseModel || t.responseModel === profile.model) && t.requestedEffort === profile.requestedEffort && t.effort === profile.effort))
    return result("route-unverified");
  if (findings.some(f=>!f.evidence.length || !f.evidence.every(c=>validSpan(unit,revision,c)))) return result("evidence-invalid");
  return result("graded");
}
export function blindPacket(unit,finding) {
  const {summary,tags,claim,evidence}=finding;
  return {task:corpus.activation.task,sources:Object.fromEntries(unit.eligible.map(p=>[p,unit.files[p]])),
    criterion:unit.issue?.criterion ?? null,boundary:unit.boundary ?? null,
    finding:{summary,tags,claim,evidence:evidence.map(({role,path,start,end,excerpt})=>({role,path,start,end,excerpt}))}};
}
function median(values) {
  if (!values.length) return null;
  const sorted=[...values].sort((a,b)=>a-b),mid=Math.floor(values.length/2);
  return sorted.length%2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2;
}
export function summarize(rows) {
  const eligible=rows.filter(r=>r.status==="graded");
  const positives=eligible.filter(r=>r.role==="positive"),decided=positives.filter(r=>typeof r.detected==="boolean");
  const controls=eligible.filter(r=>r.role==="control"),tokens=rows.map(r=>r.tokens).filter(Number.isFinite);
  const times=rows.map(r=>r.elapsedMs).filter(Number.isFinite);
  return {positiveCompleted:positives.length,positiveDenominator:decided.length,pending:positives.length-decided.length,
    detected:decided.length ? decided.filter(r=>r.detected).length : null,strict:decided.length ? decided.filter(r=>r.strict).length : null,
    controlDenominator:controls.length,flaggedControls:controls.length ? controls.filter(r=>r.findingCount>0).length : null,
    abstentions:rows.filter(r=>r.status==="no-scope").length,states:Object.fromEntries([...new Set(rows.map(r=>r.status))].map(s=>[s,rows.filter(r=>r.status===s).length])),
    tokenSum:tokens.length ? tokens.reduce((a,b)=>a+b,0) : null,metered:tokens.length,medianTokens:median(tokens),
    timed:times.length,medianElapsedMs:median(times)};
}
