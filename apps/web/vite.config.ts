import { defineConfig } from "vite";
import tailwind from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

export default defineConfig({ plugins: [tailwind()], build: { outDir: "../../dist/web", emptyOutDir: true,
  rollupOptions: { input: ["index.html", "specimen.html"].map(p => fileURLToPath(new URL(p, import.meta.url))) } } });
