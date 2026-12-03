import { useSyncExternalStore } from "react";

export const screens = {
  findings: "Findings", changes: "Scan changes", memory: "Memory",
  receipts: "Run receipts", usage: "Usage", checks: "Checks", settings: "Settings", repositories: "Repositories",
} as const;
export type Screen = keyof typeof screens;
type Parameters = Record<string, string | undefined>;

const subscribe = (update: () => void) => {
  window.addEventListener("popstate", update);
  return () => window.removeEventListener("popstate", update);
};
export function useLocation() {
  return new URLSearchParams(useSyncExternalStore(subscribe, () => location.search));
}
export function visit(params: Parameters, options: {replace?: boolean; keep?: boolean; fromList?: boolean} = {}) {
  const url = new URL(location.href);
  if (!options.keep) {
    for (const key of ["view", "repo", "issue", "source", "status", "tag", "q"]) url.searchParams.delete(key);
  }
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  if (url.href === location.href) return;
  const state = options.fromList ? {fromFindingList:true} : null;
  if (options.replace) history.replaceState(state, "", url);
  else history.pushState(state, "", url);
  window.dispatchEvent(new Event("popstate"));
}
export function repositoryName(source: string) {
  return source.replace(/[/\\]+$/, "").split(/[/\\]/).at(-1)?.replace(/\.git$/, "") || source;
}
