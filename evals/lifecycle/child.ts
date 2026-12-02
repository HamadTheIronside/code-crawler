// Only the observer and the optional crash gate are benchmark code. Inspection and persistence are production code.
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { startWorker } from "../../apps/worker/service.ts";
import { returnContract } from "../../packages/checks/typescript.ts";
import type { Check } from "../../packages/plugin-api/index.ts";
import type { WorkerOptions } from "./types.ts";

const config: WorkerOptions = JSON.parse(process.argv[2]);
const check = config.profile
  ? await (await import("../../packages/agent/inspect.ts")).piCheck(config.state, config.agentDir, config.profile)
  : returnContract;
const log = (event: unknown) => appendFileSync(join(config.state, "inspections.jsonl"), JSON.stringify(event) + "\n", { mode: 0o600 });
const observed: Check = { ...check, async inspect(snapshot, input) {
  log({ event: "entry", sha: snapshot.revision, check: check.id, version: check.version, retryOf: input?.retryOf ?? null });
  const result = await check.inspect(snapshot, input);
  log({ event: "return", sha: snapshot.revision, status: result.status, agent: result.agent ?? null });
  if (config.interrupt) {
    // The full check returned, but jobs.inspect has not written a verdict yet.
    // With Pi, the first process has already flushed/closed its actual durable transcript.
    process.send!({ event: "interrupt" });
    await new Promise<void>(() => {});
  }
  return result;
} };
const worker = await startWorker(join(config.state, "worker.sqlite"), 0, [observed], false);
process.send!({ event: "ready", url: worker.url });
process.once("message", async message => {
  if (message !== "close") throw new Error("Unexpected worker command");
  await worker.close();
  process.disconnect();
});
process.once("disconnect", () => { if (process.connected === false) process.exit(0); });
