const active = new Set<string>();

/** Allow only one concurrent export per name. */
export async function exportOnce(name: string, write: () => Promise<void>) {
  if (active.has(name)) throw new Error("Export in progress");
  active.add(name);
  await write();
  active.delete(name);
}
