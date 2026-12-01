import ts from "typescript";
import path from "node:path/posix";
import type { Snapshot } from "../plugin-api/index.ts";
import { workspaceManifests } from "../checks/packages/inventory.ts";

// Host every compiler read, including module resolution, inside the pinned Git tree.
export function programFor(snapshot: Snapshot, overrides: ts.CompilerOptions = {}) {
  const paths = new Set(snapshot.files());
  const files = new Map<string, ts.SourceFile>();
  for (const name of snapshot.files().filter(n => /\.tsx?$/.test(n) && !n.endsWith(".d.ts"))) {
    files.set("/" + name, ts.createSourceFile("/" + name, snapshot.read(name), ts.ScriptTarget.Latest, true));
  }
  const manifests = workspaceManifests(snapshot);
  const packages = new Map<string, string>();
  for (const [dir, manifest] of manifests) if (manifest.name) packages.set(manifest.name, dir);
  const options: ts.CompilerOptions = {
    module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
    allowImportingTsExtensions: true, noLib: true, types: [], noEmit: true, ...overrides,
  };
  const host: ts.CompilerHost = {
    fileExists: n => files.has(n) || paths.has(n.slice(1)),
    readFile: n => files.get(n)?.text ?? (paths.has(n.slice(1)) ? snapshot.read(n.slice(1)) : undefined),
    getSourceFile: n => files.get(n), getDefaultLibFileName: () => "",
    getCurrentDirectory: () => "/", getCanonicalFileName: n => n,
    getNewLine: () => "\n", useCaseSensitiveFileNames: () => true, writeFile() {},
    resolveModuleNames(names, containingFile) {
      return names.map(name => {
        const workspace = packages.get(name);
        const target = workspace === undefined ? name : path.join("/", workspace);
        return ts.resolveModuleName(target, containingFile, options, host).resolvedModule;
      });
    },
  };
  return ts.createProgram([...files.keys()], options, host);
}
