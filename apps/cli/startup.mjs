import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { stateDirectory } from "../../packages/core/control.mjs";

// Output a service definition; activation is a separate operator action.
export function startupUnit() {
  if (process.platform !== "linux") throw new Error("The generated systemd user unit requires Linux");
  const source = fileURLToPath(new URL("../worker/main.ts", import.meta.url));
  const worker = existsSync(source) ? source : fileURLToPath(new URL("../../dist/apps/worker/main.js", import.meta.url));
  const quote = value => '"' + value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%")
    .replaceAll("\n", "\\n").replaceAll("\r", "\\r") + '"';
  return [
    "[Unit]", "Description=Code Crawler local worker",
    "[Service]", "Type=simple", `Environment=${quote("CRAWLER_STATE=" + stateDirectory)}`,
    `Environment=${quote("CRAWLER_PORT=" + (process.env.CRAWLER_PORT ?? "43127"))}`,
    `Environment=${quote("PATH=" + process.env.PATH)}`,
    `ExecStart=${quote(process.execPath)} ${quote(worker.replaceAll("$", "$$"))}`,
    "Restart=on-failure", "UMask=0077", "[Install]", "WantedBy=default.target", "",
  ].join("\n");
}
