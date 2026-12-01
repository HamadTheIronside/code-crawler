import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, isAbsolute } from "node:path";
import { promisify } from "node:util";
import type { Check, Inspection } from "../../plugin-api/index.ts";

const exec = promisify(execFile);
const guidanceName = /(?:^|\/)(?:AGENTS|CLAUDE|SKILL)\.md$/;

export async function ratchetCheck(): Promise<Check> {
  const tool = await exec("ratchet", ["--version"]).then(r => r.stdout.trim(), () => "unavailable");
  return { apiVersion: 1, id: "ratchet", version: `1:${tool}`, triggers: ["snapshot"], async inspect(s) {
    const files = s.files();
    const guides = files.filter(p => guidanceName.test(p));
    const result: Inspection = { status: "completed", examined: [], diagnostics: [], findings: [] };
    if (!guides.length) return { ...result, diagnostics: ["No supported instruction files at this revision"] };
    const root = await mkdtemp(join(tmpdir(), "crawler-ratchet-"));
    try {
      // Ratchet enables project reference checks only inside a Git root.
      await exec("git", ["init", "--quiet", "--template="], { cwd: root });
      for (const p of files) {
        const path = resolve(root, p);
        const rel = relative(root, path);
        if (isAbsolute(rel) || rel.split(/[\\/]/)[0] === "..") throw new Error("Unrepresentable source path");
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, s.read(p), { flag: "wx" });
      }
      let output: string;
      try { output = (await exec("ratchet", ["lint", "--json"], { cwd: root, maxBuffer: Infinity })).stdout; }
      catch (err) {
        const e = err as { code?: string | number; stdout?: string };
        if (e.code === "ENOENT") return { ...result, status: "incomplete", diagnostics: ["Ratchet executable unavailable"] };
        if (!e.stdout) throw err;
        output = e.stdout;
      }
      const report = JSON.parse(output);
      if (report.version !== 1 || !Array.isArray(report.diagnostics) || !Number.isInteger(report.summary?.files))
        throw new Error("Invalid Ratchet lint report");
      result.examined = guides.map(path => ({ path, detail: `Submitted to ratchet lint --json (${report.summary.files} file(s) checked)` }));
      if (guides.some(p => p.includes("/"))) result.diagnostics.push("Ratchet may resolve nested script references against the root manifest");
      const keys = new Set<string>();
      for (const d of report.diagnostics) {
        const path = relative(root, resolve(root, d.file)).split("\\").join("/");
        if (!files.includes(path)) throw new Error("Diagnostic outside snapshot");
        if (d.code !== "W103" && d.code !== "W105") {
          result.diagnostics.push(`${path}:${d.line} ${d.code}: ${d.message}`);
          continue;
        }
        const line = s.read(path).split("\n")[d.line - 1];
        if (line === undefined || !Number.isInteger(d.line) || d.line < 1) throw new Error("Invalid diagnostic location");
        const key = `ratchet:${path}:${d.code}:${d.message}`;
        if (keys.has(key)) continue;
        keys.add(key);
        result.findings.push({ key, summary: `${path}: ${d.message}`, tags: ["stale instruction"],
          claim: { kind: "stale-instruction", subject: { path, symbol: d.message }, code: d.code },
          evidence: [{ path, revision: s.revision, role: "instruction", start: d.line, end: d.line, excerpt: line }] });
      }
      return result;
    } catch { return { ...result, status: "incomplete", diagnostics: ["Could not stage committed sources or interpret Ratchet lint JSON"] }; }
    finally { await rm(root, { recursive: true, force: true }); }
  } };
}
