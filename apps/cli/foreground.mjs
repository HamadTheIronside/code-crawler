// Task Scheduler does not allow per-task environment variables in its XML.
const [state, port, path, piDirectory] = process.argv.slice(2);
if (!state || !port || !path) throw new Error("Missing scheduled worker configuration");
Object.assign(process.env, { CRAWLER_STATE: state, CRAWLER_PORT: port, PATH: path });
if (piDirectory) process.env.PI_CODING_AGENT_DIR = piDirectory;
const { existsSync } = await import("node:fs");
const source = new URL("../worker/main.ts", import.meta.url);
await import(existsSync(source) ? source : new URL("../../dist/apps/worker/main.js", import.meta.url));
