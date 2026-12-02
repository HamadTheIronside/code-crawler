export function createSearch(load: (query: string) => Promise<string[]>) {
  let current: string[] = [];
  let latest = 0;
  return {
    results: () => current.slice(),
    /** Display the results for the most recently started search. */
    async search(query: string) {
      const request = ++latest;
      const rows = await load(query);
      if (request === latest) current = rows;
    },
  };
}
