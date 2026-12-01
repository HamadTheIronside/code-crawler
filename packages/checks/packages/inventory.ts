import path from "node:path/posix";
import { minimatch } from "minimatch";
import npa from "npm-package-arg";
import semver from "semver";
import ts from "typescript";
import type { Citation, Snapshot } from "../../plugin-api/index.ts";

export interface Dependency {
  workspace: string; manifest: string; kind: string; declared: string; resolved: string | null; importName: string;
}
interface Manifest {
  name?: string; workspaces?: string[] | { packages: string[] };
  dependencies?: Record<string, string>; devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>; optionalDependencies?: Record<string, string>;
}
interface LockEntry { version?: string; link?: boolean }

function lockEntry(packages: Record<string, LockEntry>, directory: string, name: string) {
  for (let dir = directory;; dir = path.dirname(dir)) {
    const entry = packages[path.join(dir, "node_modules", name)];
    if (entry || dir === ".") return entry;
  }
}

export function workspaceManifests(s: Snapshot) {
  const files = s.files();
  const manifests = new Map<string, Manifest>();
  if (!files.includes("package.json")) return manifests;
  const root: Manifest = JSON.parse(s.read("package.json"));
  const patterns = Array.isArray(root.workspaces) ? root.workspaces : root.workspaces?.packages ?? [];
  manifests.set(".", root);
  for (const file of files.filter(p => p.endsWith("/package.json") && !p.split("/").includes("node_modules"))) {
    const dir = path.dirname(file);
    if (patterns.some(p => !p.startsWith("!") && minimatch(dir, p)) &&
      !patterns.some(p => p.startsWith("!") && minimatch(dir, p.slice(1)))) manifests.set(dir, JSON.parse(s.read(file)));
  }
  return manifests;
}

export function inventory(s: Snapshot) {
  const files = s.files();
  const dependencies = new Map<string, Dependency[]>();
  const manifests = workspaceManifests(s);
  const local = new Set([...manifests.values()].map(m => m.name));
  const lock = ["npm-shrinkwrap.json", "package-lock.json"].find(p => files.includes(p));
  const packages = lock ? JSON.parse(s.read(lock)).packages ?? {} : {};
  for (const [dir, manifest] of manifests) {
    for (const kind of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"] as const) {
      for (const [name, declared] of Object.entries(manifest[kind] ?? {})) {
        if (local.has(name) || /^(workspace|link|file|catalog):/.test(declared)) continue;
        const spec = npa.resolve(name, declared);
        const target = spec.type === "alias" ? spec.subSpec : spec;
        if (!target?.registry || !target.name || local.has(target.name)) continue;
        const entry = lockEntry(packages, dir, name);
        if (entry?.link) continue;
        const group = dependencies.get(target.name) ?? [];
        group.push({ workspace: dir, manifest: path.join(dir, "package.json"), kind, declared,
          resolved: semver.valid(entry?.version) ?? semver.valid(target.rawSpec), importName: name });
        dependencies.set(target.name, group);
      }
    }
  }
  return { dependencies, manifests };
}

export function usage(s: Snapshot, dependencies: Dependency[], manifests: Map<string, Manifest>): Citation[] {
  const result: Citation[] = [];
  const dirs = [...manifests.keys()].sort((a, b) => b.length - a.length);
  for (const p of s.files().filter(p => /\.[cm]?[jt]sx?$/.test(p) && !p.split("/").includes("node_modules"))) {
    const owner = dirs.find(d => d !== "." && p.startsWith(d + "/")) ?? ".";
    const names = dependencies.filter(d => d.workspace === owner).map(d => d.importName);
    if (!names.length) continue;
    const file = ts.createSourceFile(p, s.read(p), ts.ScriptTarget.Latest, true);
    const lines = file.text.split("\n");
    const visit = (n: ts.Node) => {
      let specifier: ts.Node | undefined;
      if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) specifier = n.moduleSpecifier;
      if (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(n.expression) && n.expression.text === "require"))) specifier = n.arguments[0];
      if (specifier && ts.isStringLiteral(specifier) && names.some(name =>
        specifier.text === name || specifier.text.startsWith(name + "/"))) {
        const start = file.getLineAndCharacterOfPosition(specifier.getStart()).line + 1;
        result.push({ role: "use", revision: s.revision, path: p, start, end: start, excerpt: lines[start - 1] });
      }
      ts.forEachChild(n, visit);
    };
    visit(file);
  }
  return result;
}
