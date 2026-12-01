import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

// Use a unique name so verifying an installation never replaces an operator's
// service. Return cleanup only after registration succeeds.
export async function activateStartup(directory: string, definition: string) {
  const name = "code-crawler-proof-" + randomUUID();
  if (process.platform === "darwin") {
    const domain = `gui/${process.getuid!()}`;
    const file = join(directory, name + ".plist");
    await writeFile(file, definition.replace("<string>org.code-crawler.worker</string>", `<string>${name}</string>`));
    await exec("launchctl", ["bootstrap", domain, file]);
    return () => exec("launchctl", ["bootout", `${domain}/${name}`]);
  }
  if (process.platform === "win32") {
    const file = join(directory, name + ".xml");
    await writeFile(file, "\ufeff" + definition.replace('encoding="UTF-8"', 'encoding="UTF-16"'), "utf16le");
    await exec("schtasks", ["/Create", "/TN", name, "/XML", file]);
    const cleanup = async () => {
      await exec("schtasks", ["/End", "/TN", name]).catch(() => { /* Already stopped. */ });
      await exec("schtasks", ["/Delete", "/TN", name, "/F"]);
    };
    try { await exec("schtasks", ["/Run", "/TN", name]); }
    catch (error) { await cleanup(); throw error; }
    return cleanup;
  }
  if (process.platform !== "linux") throw new Error("No native startup proof for this OS");
  const runtime = process.env.XDG_RUNTIME_DIR;
  if (!runtime) throw new Error("Expected a systemd user session");
  const unit = name + ".service";
  const file = join(runtime, "systemd/user", unit);
  const systemctl = (...args: string[]) => exec("systemctl", ["--user", ...args]);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, definition, { flag: "wx" });
  const cleanup = async () => {
    try { await systemctl("stop", unit); }
    finally { await rm(file); await systemctl("daemon-reload"); }
  };
  try { await systemctl("daemon-reload"); await systemctl("start", unit); }
  catch (error) { await cleanup(); throw error; }
  return cleanup;
}
