import { defineConfig, type Plugin } from "vite";
import tailwind from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Vite's build.license covers main chunks, but excludes modules built as workers.
function workerNotices(): Plugin {
  return { name: "source-worker-notices", generateBundle(_, bundle) {
    const packages = new Set<string>();
    for (const chunk of Object.values(bundle)) {
      if (chunk.type !== "chunk") continue;
      for (const id of chunk.moduleIds) {
        const root = /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(id.replaceAll("\\", "/"))?.[1];
        if (root) packages.add(root);
      }
    }
    const notices = [...packages].sort().map(root => {
      const { name, version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
      const license = readdirSync(root).find(file => /^(license|copying)(\.|$)/i.test(file));
      if (!license) throw new Error(`License notice missing for ${name}`);
      return `## ${name} ${version}\n\n${readFileSync(join(root, license), "utf8").trim()}\n`;
    });
    this.emitFile({ type: "asset", fileName: "SOURCE-WORKER-NOTICES.md", source: notices.join("\n") });
  } };
}

export default defineConfig({ plugins: [tailwind()], worker: { format: "es", plugins: () => [workerNotices()] },
  build: { outDir: "../../dist/web", emptyOutDir: true,
  license: { fileName: "THIRD-PARTY-NOTICES.md" },
  rollupOptions: { input: ["index.html", "specimen.html"].map(p => fileURLToPath(new URL(p, import.meta.url))) } } });
