// Only these grammars are shipped. An unrecognized extension is ordinary text.
const aliases: Record<string, string> = {
  js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "jsx",
  ts: "typescript", mts: "typescript", cts: "typescript", tsx: "tsx",
  json: "json", jsonc: "jsonc", yaml: "yaml", yml: "yaml", toml: "toml",
  py: "python", sh: "shellscript", bash: "shellscript", go: "go", rs: "rust",
  css: "css", html: "html", htm: "html", md: "markdown",
};

export function language(path: string) {
  const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase();
  return ext && Object.hasOwn(aliases, ext) ? aliases[ext] : undefined;
}

export interface Token { content: string; light?: string; dark?: string }
export interface SyntaxFile { text: string; lang: string }
