import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { parseArgs } from "node:util";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { getSupportedThinkingLevels } from "@earendil-works/pi-ai/models";

export const provider = "openai-codex";
export const models = ["gpt-6.1-sol", "gpt-6.2-astra", "gpt-6.2-terra", "gpt-6.1-terra"];
export const extensionModels = ["gpt-6.2-sol"];
export const selections = ["high", "off", "minimal", "low", "medium", "xhigh", "max", "ultra"];

export async function accountRuntime() {
  assert(process.env.PI_CODING_AGENT_DIR, "Set PI_CODING_AGENT_DIR to the approved Codex OAuth Pi directory");
  assert(!process.env.OPENAI_API_KEY && !process.env.CODEX_API_KEY, "Remove API key overrides");
  const runtime = await ModelRuntime.create({ allowModelNetwork: false });
  assert.equal((await runtime.checkAuth(provider))?.type, "oauth", "Requires the operator's Codex OAuth login");
  return runtime;
}

export function verifyEndpoint(model) {
  assert.equal(model.provider, provider);
  assert.equal(model.api, "openai-codex-responses");
  assert.equal(model.baseUrl.replace(/\/$/, ""), "https://chatgpt.com/backend-api");
}

export function atomicJSON(path, value) {
  const scratch = `${path}.${process.pid}.tmp`;
  writeFileSync(scratch, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
  renameSync(scratch, path);
}

// Only classification leaves this process; never export provider error bodies or model text.
export function failureCode(message = "") {
  if (/retry|limit reached|too many requests|429|quota/i.test(message)) return "rate-limit";
  if (/unauthori[sz]ed|authentication|expired|invalid_grant|refresh token|401\b/i.test(message)) return "authentication";
  if (/not supported|unsupported|invalid.{0,30}effort|not found|not available/i.test(message)) return "rejected-selection";
  if (/connection|timeout|network|fetch failed|502|503|504/i.test(message)) return "transport";
  return "provider-error";
}

async function probe(runtime, model, requestedEffort) {
  const levels = getSupportedThinkingLevels(model);
  const base = { model: model.id, requestedEffort, effort: null, responseModel: null };
  if (!levels.includes(requestedEffort)) return { ...base, status: "unsupported", reason: "not-selectable-in-pi" };
  let outbound = null;
  const response = await runtime.completeSimple(model, {
    systemPrompt: "Reply OK.",
    messages: [{ role: "user", content: "Check connectivity.", timestamp: Date.now() }],
  }, {
    reasoning: requestedEffort,
    onPayload(body) {
      assert.equal(body.model, model.id);
      outbound = body.reasoning?.effort ?? null;
    },
  });
  const effort = outbound;
  const responseModel = response.responseModel ?? null;
  const observation = { ...base, effort, responseModel };
  if (response.stopReason !== "stop") {
    const reason = failureCode(response.errorMessage);
    return { ...observation, status: reason === "rejected-selection" ? "unsupported" : "failed", reason };
  }
  if (response.provider !== provider || response.model !== model.id ||
      (responseModel && responseModel !== model.id) || !effort)
    return { ...observation, status: "unverified", reason: "route-not-confirmed" };
  if (effort !== (requestedEffort === "off" ? "none" : requestedEffort))
    return { ...observation, status: "alias", reason: "different-wire-effort" };
  return { ...observation, status: "supported", reason: "accepted-explicit-request" };
}

async function main() {
  const { values } = parseArgs({ options: { out: { type: "string" }, retry: { type: "boolean" }, extension: { type: "string" } } });
  if (values.extension) assert(extensionModels.includes(values.extension), "Only probe an explicitly selected extension model");
  const selected = values.extension ? [values.extension] : models.filter(m => m !== "gpt-6.1-sol");
  assert(values.out, "Supply a new capability evidence path; the original Sol 6.1 cohort is archival");
  const path = resolve(values.out);
  process.umask(0o077);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const runtime = await accountRuntime();
  const result = existsSync(path) ? JSON.parse(readFileSync(path)) : { schemaVersion: 1, provider,
    ...(values.extension ? { extension: values.extension } : {}), probes: [] };
  assert.equal(result.provider, provider);
  assert.equal(result.extension, values.extension, "Do not append an extension to the original capability evidence");
  const terra = runtime.getModel(provider, "gpt-6.2-terra");
  const todo = [];
  for (const id of selected) {
    if (terra && id === "gpt-6.1-terra") continue;
    const model = runtime.getModel(provider, id);
    for (const requestedEffort of selections) {
      const previous = result.probes.findLast(p => p.model === id && p.requestedEffort === requestedEffort);
      if (previous && !(values.retry && previous.status === "failed")) continue;
      if (model) verifyEndpoint(model);
      todo.push(async () => {
        let row;
        try {
          row = model ? await probe(runtime, model, requestedEffort) :
            { model: id, requestedEffort, effort: null, responseModel: null, status: "unsupported", reason: "model-not-in-pi" };
        } catch (error) {
          row = { model: id, requestedEffort, effort: null, responseModel: null, status: "failed", reason: failureCode(String(error)) };
        }
        result.probes.push(row);
        atomicJSON(path, result);
        console.log(JSON.stringify(row));
      });
    }
  }
  try { await Promise.all(Array.from({ length: 2 }, async () => { while (todo.length) await todo.shift()(); })); }
  finally { await runtime.settleCredentialWrites(); }
}

if (import.meta.main) await main();
