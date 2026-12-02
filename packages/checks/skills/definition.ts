import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { basename, isAbsolute, posix } from "node:path";
import { Minimatch } from "minimatch";
import { parse } from "yaml";
import type { Snapshot } from "../../plugin-api/index.ts";
import type { SkillActivation, SkillReceipt } from "../../protocol/client.ts";

export function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function validId(id: string) {
  return /^[a-zA-Z0-9_][\w.-]*$/.test(id);
}

export function entryPath(path: string) {
  if (path.includes("\\") || /^[a-z]:/i.test(path) || path.split("/").some(part => !part || part === "." || part === "..") ||
      posix.basename(path) !== "SKILL.md") throw new Error("Expected a repository-relative SKILL.md");
  return path;
}

function patterns(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(p => typeof p === "string" && p.trim() && !p.includes("\\") &&
    !/^(?:\/|!|[a-z]:)/i.test(p) && !p.split("/").includes(".."));
}

export function activation(value: unknown): SkillActivation {
  if (!object(value) || Object.keys(value).some(k => !["skill", "include", "exclude", "task"].includes(k)) ||
      typeof value.skill !== "string" || typeof value.task !== "string" || !value.task.trim() ||
      !patterns(value.include) || !value.include.length || (value.exclude !== undefined && !patterns(value.exclude)))
    throw new Error("A skill check requires a skill, a review task and nonempty repo-relative include globs; exclude is optional");
  if (value.skill.startsWith("installed:")) {
    if (!validId(value.skill.slice(10))) throw new Error("Invalid installed skill ID");
  } else {
    if (!value.skill.startsWith("./")) throw new Error("Select installed:<id> or ./path/to/SKILL.md");
    entryPath(value.skill.slice(2));
  }
  return { skill: value.skill, task: value.task.trim(), include: value.include, exclude: value.exclude ?? [] };
}

export function skillText(text: string) {
  const doc = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const header = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(doc);
  if (doc.startsWith("---\n") && !header) throw new Error("Unclosed skill frontmatter");
  if (header) {
    let meta;
    try { meta = parse(header[1]); } catch { throw new Error("Invalid skill frontmatter"); }
    if (!object(meta)) throw new Error("Invalid skill frontmatter");
    if (meta["allowed-tools"]) throw new Error("Skill declares tool requirements; only self-contained read-only reviews are supported");
  }
  const instructions = doc.slice(header?.[0].length ?? 0).trim();
  if (!instructions || doc.includes("\0")) throw new Error("Expected nonempty Markdown instructions");
  return instructions;
}

export interface SkillSource { text: string; pin?: string }
export interface SkillDefinition {
  id: string;
  instructions: string;
  receipt: SkillReceipt;
  matches(path: string): boolean;
}

export function localSkill(path: unknown): SkillSource {
  if (typeof path !== "string" || !isAbsolute(path) || basename(path) !== "SKILL.md" || !lstatSync(path).isFile())
    throw new Error("Expected an absolute path to a regular SKILL.md");
  return { text: readFileSync(path, "utf8") };
}

export function installedSource(id: string, local: Map<string, unknown>, managed?: Map<string, SkillSource>): SkillSource {
  const pinned = managed?.get(id);
  if (pinned && local.has(id)) throw new Error("Ambiguous installed skill ID");
  if (pinned) return pinned;
  try { return localSkill(local.get(id)); } catch { throw new Error("Installed SKILL.md unavailable"); }
}

export function definition(id: string, config: SkillActivation, snapshot: Snapshot,
                           installed: (id: string) => SkillSource): SkillDefinition {
  const ref = config.skill;
  const source = ref.startsWith("installed:") ? installed(ref.slice(10)) : { text: snapshot.read(entryPath(ref.slice(2))) };
  const instructions = skillText(source.text);
  const digest = createHash("sha256").update(source.text).digest("hex");
  const compile = (p: string) => new Minimatch(p, { dot: true, platform: "linux", nonegate: true, nocomment: true });
  const include = config.include.map(compile), exclude = (config.exclude ?? []).map(compile);
  return { id, instructions, receipt: { ...config, digest, pin: source.pin },
    matches: path => include.some(m => m.match(path)) && !exclude.some(m => m.match(path)) };
}
