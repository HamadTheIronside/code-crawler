export interface Target {
  name: string;
  requires: string[];
}

/** Build an acyclic target manifest, running each target after all its prerequisites. */
export async function build(targets: Target[], run: (name: string) => Promise<void>) {
  const byName = new Map(targets.map(target => [target.name, target]));
  const done = new Set<string>();
  async function visit(name: string) {
    if (done.has(name)) return;
    const target = byName.get(name);
    if (!target) throw new Error(`Unknown target: ${name}`);
    await run(target.name);
    for (const dependency of target.requires) await visit(dependency);
    done.add(name);
  }
  for (const target of targets) await visit(target.name);
}
