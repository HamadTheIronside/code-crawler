import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { stateDirectory } from "../../packages/core/control.mjs";

// Output a service definition; activation is a separate operator action.
export function startupUnit(platform = process.platform) {
  const source = fileURLToPath(new URL("../worker/main.ts", import.meta.url));
  const worker = existsSync(source) ? source : fileURLToPath(new URL("../../dist/apps/worker/main.js", import.meta.url));
  const xml = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const env = { CRAWLER_STATE: stateDirectory, CRAWLER_PORT: process.env.CRAWLER_PORT ?? "43127", PATH: process.env.PATH ?? "" };
  if (process.env.PI_CODING_AGENT_DIR) env.PI_CODING_AGENT_DIR = process.env.PI_CODING_AGENT_DIR;
  if (platform === "darwin") return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>org.code-crawler.worker</string>
<key>ProgramArguments</key><array><string>${xml(process.execPath)}</string><string>${xml(worker)}</string></array>
<key>EnvironmentVariables</key><dict>${Object.entries(env).map(([k,v]) => `<key>${k}</key><string>${xml(v)}</string>`).join("")}</dict>
<key>RunAtLoad</key><true/><key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
</dict></plist>\n`;
  if (platform === "win32") {
    const user = process.env.USERDOMAIN && process.env.USERNAME ? `${process.env.USERDOMAIN}\\${process.env.USERNAME}` : process.env.USERNAME;
    if (!user) throw new Error("Cannot identify the Windows task user");
    const quoteArg = arg => '"' + arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1") + '"';
    const args = [fileURLToPath(new URL("./foreground.mjs", import.meta.url)), env.CRAWLER_STATE, env.CRAWLER_PORT, env.PATH];
    if (env.PI_CODING_AGENT_DIR) args.push(env.PI_CODING_AGENT_DIR);
    return `<?xml version="1.0" encoding="UTF-8"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
<Triggers><LogonTrigger><Enabled>true</Enabled><UserId>${xml(user)}</UserId></LogonTrigger></Triggers>
<Principals><Principal id="Operator"><UserId>${xml(user)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><StartWhenAvailable>true</StartWhenAvailable><ExecutionTimeLimit>PT0S</ExecutionTimeLimit></Settings>
<Actions Context="Operator"><Exec><Command>${xml(process.execPath)}</Command><Arguments>${xml(args.map(quoteArg).join(" "))}</Arguments></Exec></Actions>
</Task>\n`;
  }
  if (platform !== "linux") throw new Error(`Startup definition unavailable for ${platform}`);
  const quote = value => '"' + value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%")
    .replaceAll("\n", "\\n").replaceAll("\r", "\\r") + '"';
  return [
    "[Unit]", "Description=Code Crawler local worker",
    "[Service]", "Type=simple", ...Object.entries(env).map(([k,v]) => `Environment=${quote(k + "=" + v)}`),
    `ExecStart=${quote(process.execPath)} ${quote(worker.replaceAll("$", "$$"))}`,
    "Restart=on-failure", "UMask=0077", "[Install]", "WantedBy=default.target", "",
  ].join("\n");
}
