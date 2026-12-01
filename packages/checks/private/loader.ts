import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve, posix } from "node:path";
import { Worker } from "node:worker_threads";
import type { Check, Inspection, Snapshot } from "../../plugin-api/index.ts";

type Modules = Record<string, string>;
function unavailable(id: string, reason: string): Check {
  return { apiVersion: 1, id, version: `unavailable:${reason}`, triggers: ["snapshot"],
    inspect: () => ({ status: "incomplete", findings: [], examined: [], diagnostics: [reason] }) };
}
function installedModules(folder: string): Modules {
  const entries = readdirSync(folder, { recursive: true, withFileTypes: true });
  return Object.fromEntries(entries.filter(e => e.isFile() && /\.m?js$/.test(e.name)).map(e => {
    const path = join(e.parentPath, e.name);
    return [relative(folder, path).split("\\").join("/"), readFileSync(path, "utf8")];
  }));
}
function committedModules(s: Snapshot, folder: string): Modules {
  const normalized = posix.normalize(folder);
  if (!folder.startsWith("./") || normalized.startsWith("../") || normalized === "..") throw new Error();
  const prefix = normalized === "." ? "" : normalized.replace(/\/$/, "") + "/";
  return Object.fromEntries(s.files().filter(p => p.startsWith(prefix) && /\.m?js$/.test(p))
    .map(p => [p.slice(prefix.length), s.read(p)]));
}
function moduleCheck(id: string, modules: Modules, directory: string, signal: AbortSignal): Check {
  if (!Object.hasOwn(modules, "index.mjs")) return unavailable(id, "Missing index.mjs");
  const hash = createHash("sha256");
  for (const path of Object.keys(modules).sort()) hash.update(JSON.stringify([path, modules[path]]));
  return { apiVersion: 1, id, version: `modules-1:${hash.digest("hex")}`, triggers: ["snapshot"],
    async inspect(s) {
      const file = import.meta.url.endsWith(".ts") ? "./runner.ts" : "./runner.js";
      const worker = new Worker(new URL(file, import.meta.url), {
        execArgv: [], workerData: { id, modules, directory, revision: s.revision } });
      const stop = () => { void worker.terminate(); };
      signal.addEventListener("abort", stop, { once: true });
      try {
        signal.throwIfAborted();
        return await new Promise<Inspection>((ok, fail) => worker.once("message", ok).once("error", fail)
          .once("exit", () => fail(new Error("Check exited without an inspection"))));
      } finally { signal.removeEventListener("abort", stop); await worker.terminate(); }
    } };
}

export function privateChecks(state: string, s: Snapshot, directory: string, reserved: Set<string>, signal: AbortSignal) {
  const checks = new Map<string, Check>();
  const installed = new Map<string, string>();
  function register(config: string, local: boolean) {
    const values: unknown = JSON.parse(config).checks;
    if (!values || typeof values !== "object" || Array.isArray(values)) throw new Error();
    for (const [id, folder] of Object.entries(values)) {
      if (!/^[\w.-]+$/.test(id) || reserved.has(id)) throw new Error();
      try {
        if (typeof folder !== "string" || !folder) throw new Error();
        let modules: Modules;
        if (local) {
          installed.set(id, resolve(state, folder));
          modules = installedModules(installed.get(id)!);
        } else if (folder.startsWith("installed:")) {
          const registered = installed.get(folder.slice("installed:".length));
          if (!registered) throw new Error();
          modules = installedModules(registered);
        } else modules = committedModules(s, folder);
        checks.set(id, moduleCheck(id, modules, directory, signal));
      } catch { checks.set(id, unavailable(id, "Configured check folder or module unavailable")); }
    }
  }
  const operatorFile = join(state, "checks.json");
  if (existsSync(operatorFile)) {
    try { register(readFileSync(operatorFile, "utf8"), true); }
    catch { checks.set("operator-config", unavailable("operator-config", "Invalid operator checks.json")); }
  }
  if (s.files().includes(".code-crawler.json")) {
    try { register(s.read(".code-crawler.json"), false); }
    catch { checks.set("repo-config", unavailable("repo-config", "Invalid committed .code-crawler.json")); }
  }
  return [...checks.values()];
}
