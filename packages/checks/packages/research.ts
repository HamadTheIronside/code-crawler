import semver from "semver";
import type { Check, Snapshot } from "../../plugin-api/index.ts";
import { inventory, usage, type Dependency } from "./inventory.ts";
import type { ReleaseNote } from "./notes.ts";

export type Metadata = { url: string; versions: string[]; tags: Record<string, string> };
export const releaseVersion = "1.1.0";
export function research(name: string, deps: Dependency[], manifests: ReturnType<typeof inventory>["manifests"],
                          meta: Metadata, newVersions: string[], releaseNotes: ReleaseNote[]): Check {
  return { apiVersion: 1, id: "package-releases", version: releaseVersion, triggers: ["release", "snapshot"],
    inspect(snapshot: Snapshot) {
      const evidence = usage(snapshot, deps, manifests);
      const latest = meta.tags.latest ?? null;
      const workspaces = deps.map(d => ({ ...d, applicability: newVersions.map(version => ({
        version, withinDeclaredRange: semver.validRange(d.declared) ? semver.satisfies(version, d.declared) : null,
        newerThanResolved: d.resolved ? semver.gt(version, d.resolved) : null,
      })) }));
      const examined = deps.map(d => ({ path: d.manifest, detail: `Read direct ${d.kind} declaration and checked registry metadata for ${name}` }));
      const outdated = !!semver.valid(latest) && deps.some(d => !d.resolved || semver.lt(d.resolved, latest));
      const status = "completed" as const;
      const diagnostics = deps.some(d => !d.resolved) ? ["At least one exact workspace resolution is unavailable"] : [];
      if (!outdated && !newVersions.length) return { status, diagnostics, examined, findings: [] };
      if (!releaseNotes.length) diagnostics.push("Version-specific publisher release notes unavailable; API changes not verified");
      return { status, examined, diagnostics, findings: [{
        key: `package:${name}`, tags: ["upstream release"], summary: newVersions.length ?
          `${name} published ${newVersions.join(", ")}; latest is ${latest ?? "unknown"}` :
          `${name}: latest is ${latest ?? "unknown"}; local resolutions ${[...new Set(deps.map(d => d.resolved ?? "unknown"))].join(", ")}`,
        claim: { kind: "package-release", subject: { path: "package.json", symbol: name }, workspaces,
          revision: snapshot.revision, upstream: meta.url, latest, newVersions,
          channels: newVersions.map(version => ({ version, tags: Object.keys(meta.tags).filter(t => meta.tags[t] === version),
            prerelease: !!semver.prerelease(version), major: semver.major(version) })),
          releaseNotes, useSites: evidence.length },
        evidence,
      }] };
    } };
}
