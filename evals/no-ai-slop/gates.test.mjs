import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("the candidate cannot start without the reviewed baseline and pins",()=>{
  const root=mkdtempSync(join(tmpdir(),"prose-gate-"));
  try {
    const r=spawnSync(process.execPath,["evals/no-ai-slop/matrix.mjs","candidate",root],{encoding:"utf8"});
    assert.notEqual(r.status,0); assert.match(r.stderr,/reviewed baseline/);
  } finally {rmSync(root,{recursive:true,force:true});}
});
