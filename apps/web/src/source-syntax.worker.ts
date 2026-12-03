import { createHighlighterCore } from "@shikijs/core";
import { createJavaScriptRegexEngine } from "@shikijs/engine-javascript";
import light from "@shikijs/themes/github-light-high-contrast";
import dark from "@shikijs/themes/github-dark-high-contrast";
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
    const highlighter = await createHighlighterCore({ engine: createJavaScriptRegexEngine(), themes: [light,dark],
      langs: [...names].map(name => grammars[name]()) });
    const tokens = data.map(file => file && highlighter.codeToTokensWithThemes(file.text, {
      lang: file.lang, themes: {light:light.name,dark:dark.name},
    }).map(line => line.map(({ content, variants }): Token => ({
      content, light:variants.light.color, dark:variants.dark.color,
    }))));
    highlighter.dispose();
    self.postMessage(tokens);
  } catch { self.postMessage(null); } // Keep the readable text if a browser cannot load a grammar.
};
