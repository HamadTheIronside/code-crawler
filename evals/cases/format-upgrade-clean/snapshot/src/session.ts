/** Session files written before the tab-list format. */
type SingleTab = { version: 1; path: string };
type TabList = { version: 2; tabs: string[] };

export function restore(file: SingleTab | TabList): string[] {
  if (file.version === 2) return file.tabs.slice();
  return [file.path];
}
