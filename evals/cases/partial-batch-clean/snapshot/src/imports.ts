export interface ImportReceipt {
  saved: string[];
  /** Row IDs rejected by the destination. */
  rejected: string[];
}

export async function importRows(ids: string[], save: (id: string) => Promise<void>): Promise<ImportReceipt> {
  const attempts = await Promise.allSettled(ids.map(id => save(id)));
  const saved = ids.filter((_, n) => attempts[n].status === "fulfilled");
  return { saved, rejected: ids.filter((_, n) => attempts[n].status === "rejected") };
}
