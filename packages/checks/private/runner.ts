import { parentPort, workerData } from "node:worker_threads";
import { getQuickJS } from "quickjs-emscripten";
import { snapshot } from "../../git/snapshot.ts";
import type { Citation, Inspection } from "../../plugin-api/index.ts";

const { id, modules, directory, revision } = workerData;
const source = snapshot(directory, revision);
function validateEvidence(evidence: Citation[]) {
  if (!Array.isArray(evidence)) throw new Error("Invalid evidence");
  for (const c of evidence) {
    if (c.revision !== revision || !Number.isInteger(c.start) || !Number.isInteger(c.end) ||
        c.start < 1 || c.end < c.start || typeof c.role !== "string") throw new Error("Invalid citation");
    const lines = source.read(c.path).split("\n");
    if (c.end > lines.length || c.excerpt !== lines.slice(c.start - 1, c.end).join("\n")) throw new Error("Invalid excerpt");
  }
}
const vm = (await getQuickJS()).newContext();
try {
  vm.runtime.setModuleLoader(name => {
    if (!Object.hasOwn(modules, name)) throw new Error("Missing check module");
    return modules[name];
  });
  vm.newFunction("read", path => vm.newString(source.read(vm.getString(path)))).consume(fn => vm.setProp(vm.global, "read", fn));
  const script = `import check from "./index.mjs";
    if(check.apiVersion !== 1) throw Error("Incompatible check API");
    if(check.id !== ${JSON.stringify(id)} || typeof check.version !== "string" ||
      typeof check.inspect !== "function" || !check.triggers?.includes("snapshot")) throw Error("Invalid check definition");
    globalThis.inspection = await check.inspect(Object.freeze({revision:${JSON.stringify(revision)},
      files:()=>${JSON.stringify(source.files())},read:globalThis.read}));`;
  const evaluation = vm.unwrapResult(vm.evalCode(script, "entry.mjs", { type: "module" }));
  try {
    vm.unwrapResult(vm.runtime.executePendingJobs());
    const settled = vm.getPromiseState(evaluation);
    if (settled.type === "rejected") {
      const error = vm.dump(settled.error); settled.error.dispose(); throw new Error(error?.message);
    }
    if (settled.type === "fulfilled") settled.value.dispose();
    const result = vm.getProp(vm.global, "inspection").consume(handle => vm.dump(handle)) as Inspection;
    if (!result || !["completed", "incomplete"].includes(result.status) || !Array.isArray(result.examined) ||
        !Array.isArray(result.diagnostics) || !result.diagnostics.every(d => typeof d === "string") || !Array.isArray(result.findings))
      throw new Error("Invalid inspection");
    const keys = new Set<string>();
    for (const f of result.findings) {
      if (typeof f.key !== "string" || keys.has(f.key) || typeof f.summary !== "string" ||
          !Array.isArray(f.tags) || !f.tags.every(tag => typeof tag === "string") || typeof f.claim?.kind !== "string" ||
          typeof f.claim.subject?.path !== "string" || typeof f.claim.subject.symbol !== "string") throw new Error();
      keys.add(f.key);
      validateEvidence(f.evidence);
      delete f.testEvidence;
    }
    const { status, examined, diagnostics, findings, corrections } = result;
    if (corrections !== undefined) {
      if (!Array.isArray(corrections)) throw new Error("Invalid corrections");
      for (const correction of corrections) {
        if (typeof correction.key !== "string") throw new Error("Invalid correction key");
        validateEvidence(correction.evidence);
      }
    }
    parentPort!.postMessage({ status, examined, diagnostics, findings, corrections });
  } finally { evaluation.dispose(); }
} catch (e) {
  const reason = (e as Error).message === "Incompatible check API" ? "Incompatible check API" : "Check failed or returned an invalid inspection";
  parentPort!.postMessage({ status: "incomplete", findings: [], examined: [], diagnostics: [`${id}: ${reason}`] });
} finally { vm.dispose(); }
