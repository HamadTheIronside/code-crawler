import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { processRequest } from "../../packages/core/control.mjs";

export async function processCommand(command) {
  if (command !== "start") return processRequest(command);
  try { return await processRequest("status"); } catch (e) {
    if (!["ENOENT", "ECONNREFUSED"].includes(e.code)) throw e;
  }
  const compiled = fileURLToPath(new URL("../../dist/apps/worker/main.js", import.meta.url));
  const source = fileURLToPath(new URL("../worker/main.ts", import.meta.url));
  return new Promise((ok, fail) => {
    const child = spawn(process.execPath, [existsSync(source) ? source : compiled], {
      detached: true, cwd: tmpdir(), stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true,
    });
    child.once("error", fail);
    child.once("message", data => {
      child.disconnect(); child.unref();
      if (data.error) fail(new Error(data.error));
      else ok(data);
    });
    child.once("exit", code => fail(new Error(`Worker stopped before startup (exit ${code})`)));
  });
}
