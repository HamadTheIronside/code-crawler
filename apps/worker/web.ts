import { readFile } from "node:fs/promises";
import type { ServerResponse } from "node:http";

const assets = import.meta.url.endsWith(".ts") ? new URL("../../dist/web/", import.meta.url) : new URL("../../web/", import.meta.url);
const types = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8" };

// Only serve the built entry point and Vite's immutable assets. Repository files
// and state are never static files; source reads go through the revision API.
export async function serveWeb(path: string, res: ServerResponse) {
  const file = path === "/" ? "index.html" : path.slice(1);
  if (file !== "index.html" && !/^assets\/[\w.-]+\.(?:js|css)$/.test(file)) return false;
  try {
    const data = await readFile(new URL(file, assets));
    res.writeHead(200, {
      "content-type": types[file.split(".").at(-1) as keyof typeof types],
      "cache-control": file === "index.html" ? "no-cache" : "private, max-age=31536000, immutable",
      "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    res.end(data); return true;
  } catch { return false; }
}
