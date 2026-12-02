import assert from "node:assert/strict";
import { blindPacket, sha, strictSupport } from "./assessment.mjs";

export const packetId=(unit,finding)=>sha(JSON.stringify(blindPacket(unit,finding)));
export function publicEvidence(unit,finding,decision) {
  return {assessment:decision.reason,citations:finding.evidence.map(({path,start,end})=>({
    path:Object.hasOwn(unit.files,path)?path:"[outside fixture]",start,end}))};
}
export function checkedDecision(decision,hasTarget) {
  assert(decision && ["target","other-valid","unfounded","uncertain"].includes(decision.verdict));
  assert(hasTarget || decision.verdict!=="target","No target exists on a control");
  assert(typeof decision.authorshipGuess==="boolean" && typeof decision.reason==="string" && decision.reason.trim());
  return {verdict:decision.verdict,authorshipGuess:decision.authorshipGuess,reason:decision.reason};
}
export function scoreFindings(unit,rev,findings,status,decisions) {
  const result={detected:null,strict:null,controlFlag:null,duplicates:null,judgments:[]};
  if(status!=="graded") return result;
  for(const finding of findings) {
    const id=packetId(unit,finding);
    assert(decisions.has(id),"Missing blind decision for "+id);
    const d=checkedDecision(decisions.get(id),!!unit.issue);
    result.judgments.push({verdict:d.verdict,authorshipGuess:d.authorshipGuess,...publicEvidence(unit,finding,d),
      strict:d.verdict==="target" && strictSupport(unit,rev,finding.evidence)});
  }
  if(unit.role==="control") result.controlFlag=findings.length>0;
  if(unit.role!=="positive") return result;
  const targets=result.judgments.filter(d=>d.verdict==="target");
  const pending=result.judgments.some(d=>d.verdict==="uncertain");
  result.detected=targets.length>0 ? true : pending ? null : false;
  result.strict=targets.some(d=>d.strict) ? true : result.detected===null ? null : false;
  result.duplicates=Math.max(0,targets.length-1);
  return result;
}
