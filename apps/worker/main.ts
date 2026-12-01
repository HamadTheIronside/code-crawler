import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { startWorker } from "./service.ts";

const state = process.env.CRAWLER_STATE ?? join(homedir(), ".code-crawler");
mkdirSync(state, { recursive: true, mode: 0o700 });
const worker = await startWorker(join(state, "worker.sqlite"), Number(process.env.CRAWLER_PORT ?? 43127));
console.log(worker.url);
process.once("SIGTERM", worker.close);
process.once("SIGINT", worker.close);
