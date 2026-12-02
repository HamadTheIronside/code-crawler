import { createHighlighterCore } from "@shikijs/core";
import { createJavaScriptRegexEngine } from "@shikijs/engine-javascript";
import theme from "@shikijs/themes/github-light-high-contrast";
import type { LanguageRegistration } from "@shikijs/core";
import type { SyntaxFile, Token } from "./source-languages.ts";

const grammars: Record<string, () => Promise<{ default: LanguageRegistration[] }>> = {
  javascript: () => import("@shikijs/langs/javascript"), jsx: () => import("@shikijs/langs/jsx"),
  typescript: () => import("@shikijs/langs/typescript"), tsx: () => import("@shikijs/langs/tsx"),
  json: () => import("@shikijs/langs/json"), jsonc: () => import("@shikijs/langs/jsonc"),
  yaml: () => import("@shikijs/langs/yaml"), toml: () => import("@shikijs/langs/toml"),
  python: () => import("@shikijs/langs/python"), shellscript: () => import("@shikijs/langs/shellscript"),
  go: () => import("@shikijs/langs/go"), rust: () => import("@shikijs/langs/rust"),
  css: () => import("@shikijs/langs/css"), html: () => import("@shikijs/langs/html"),
  markdown: () => import("@shikijs/langs/markdown"),
};

self.onmessage = async ({ data }: MessageEvent<(SyntaxFile | null)[]>) => {
  try {
    const names = new Set(data.flatMap(file => file ? [file.lang] : []));
    const highlighter = await createHighlighterCore({ engine: createJavaScriptRegexEngine(), themes: [theme],
      langs: [...names].map(name => grammars[name]()) });
    const tokens = data.map(file => file && highlighter.codeToTokensBase(file.text, { lang: file.lang, theme: theme.name })
      .map(line => line.map(({ content, color }): Token => ({ content, color }))));
    highlighter.dispose();
    self.postMessage(tokens);
  } catch { self.postMessage(null); } // Keep the readable text if a browser cannot load a grammar.
};
