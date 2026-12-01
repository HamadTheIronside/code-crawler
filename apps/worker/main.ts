import { chmodSync, mkdirSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:net";
import { join } from "node:path";
import { startWorker } from "./service.ts";
import { socketPath, stateDirectory, processRequest } from "../../packages/core/control.mjs";

async function main() {
  mkdirSync(stateDirectory, { recursive: true, mode: 0o700 });
  // Serialize startup through publication of the control socket. A second
  // launcher can then return the live owner's status rather than racing bind().
  const startup = new DatabaseSync(join(stateDirectory, "startup.sqlite"));
  startup.exec("PRAGMA busy_timeout=10000; BEGIN IMMEDIATE");
  // The OS releases this installation lease even on abnormal termination.
  const lease = new DatabaseSync(join(stateDirectory, "owner.sqlite"));
  try { lease.exec("BEGIN EXCLUSIVE"); }
  catch {
    lease.close();
    startup.close();
    const owner = await processRequest("status").catch(() => { throw new Error("Another worker is starting or stopping"); });
    if (process.send) process.send(owner);
    else console.log(owner);
    return;
  }
  const worker = await startWorker(join(stateDirectory, "worker.sqlite"), Number(process.env.CRAWLER_PORT ?? 43127));
  if (process.platform !== "win32") rmSync(socketPath, { force: true });
  const status = { pid: process.pid, url: worker.url };
  let stopping: Promise<void> | undefined;
  const shutdown = () => stopping ??= worker.close().then(() => { control.close(); lease.close(); });
  const control = createServer(socket => {
    socket.setEncoding("utf8");
    let line = "";
    socket.on("data", data => {
      line += data;
      if (!line.includes("\n")) return;
      if (line === "stop\n") {
        void shutdown().then(() => socket.end(JSON.stringify({ stopped: true })));
      } else socket.end(JSON.stringify(line === "status\n" ? status : { error: "Unknown process control" }));
    });
    socket.on("error", () => socket.destroy());
  });
  try {
    await new Promise<void>((ok, fail) => control.once("error", fail).listen(socketPath, ok));
    if (process.platform !== "win32") chmodSync(socketPath, 0o600);
    startup.close();
    if (process.send) process.send(status);
    else console.log(worker.url);
    process.once("SIGTERM", shutdown);
    process.once("SIGINT", shutdown);
  } catch (e) { await worker.close(); lease.close(); throw e; }
}
main().catch(e => {
  if (process.send) process.send({ error: e.message });
  else console.error(e.message);
  process.exitCode = 1;
});
