export interface Page {
  entries: string[];
  /** Continuation token, absent on the last page. */
  next?: string;
}

export async function listEntries(fetchPage: (cursor?: string) => Promise<Page>) {
  const entries: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await fetchPage(cursor);
    entries.push(...page.entries);
    cursor = page.next;
  } while (cursor !== undefined);
  return entries;
}
