import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const project = fileURLToPath(new URL("../", import.meta.url));

/** Source-based worker fingerprint, compatible with the original snapshot runner. */
export function crawlerBuild() {
  const hash = createHash("sha256");
  const inputs = ["package-lock.json"];
  for (const dir of ["apps/worker", "packages/agent", "packages/core", "packages/checks", "packages/git", "packages/memory", "packages/plugin-api", "packages/protocol"]) {
    for (const entry of readdirSync(join(project, dir), { recursive: true, withFileTypes: true })) {
      if (entry.isFile() && /\.(ts|mjs|yaml)$/.test(entry.name)) inputs.push(relative(project, join(entry.parentPath, entry.name)));
    }
  }
  for (const path of inputs.sort()) hash.update(path.replaceAll("\\", "/") + "\0").update(readFileSync(join(project, path))).update("\0");
  return `sha256:${hash.digest("hex")}`;
}
