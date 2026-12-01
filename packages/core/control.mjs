import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { connect } from "node:net";

export const stateDirectory = resolve(process.env.CRAWLER_STATE ?? join(homedir(), ".code-crawler"));
const suffix = createHash("sha256").update(stateDirectory).digest("hex").slice(0, 32);
export const socketPath = process.platform === "win32" ? `\\\\.\\pipe\\code-crawler-${suffix}` : join(stateDirectory, "control.sock");

/** @param {"status" | "stop"} command */
export function processRequest(command) {
  return new Promise((ok, fail) => {
    let response = "";
    const client = connect(socketPath);
    client.setEncoding("utf8").once("connect", () => client.write(command + "\n"));
    client.on("data", chunk => { response += chunk; });
    client.once("end", () => { try { ok(JSON.parse(response)); } catch (e) { fail(e); } });
    client.once("error", fail);
  });
}
