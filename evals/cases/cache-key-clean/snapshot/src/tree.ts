export interface Trees {
  get(workspace: string, revision: string): Promise<string[]>;
}

export function cachedTrees(store: Trees) {
  const cache = new Map<string, string[]>();
  return async function readTree(workspace: string, revision: string) {
    const key = JSON.stringify([workspace, revision]);
    if (!cache.has(key)) cache.set(key, await store.get(workspace, revision));
    return cache.get(key)!.slice();
  };
}
