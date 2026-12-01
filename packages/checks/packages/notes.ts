import { createHash } from "node:crypto";
import { entries } from "tar";
import semver from "semver";

export interface ReleaseNote { version: string; source: string; file: string; heading: string; text: string }

export async function publishedNotes(version: string, dist: { tarball?: string; integrity?: string } | undefined,
  registry: URL, headers: HeadersInit, signal: AbortSignal): Promise<ReleaseNote[]> {
  if (!dist?.tarball || !dist.integrity) return [];
  const url = new URL(dist.tarball);
  if (url.origin !== registry.origin || !url.pathname.startsWith(registry.pathname.replace(/\/?$/, "/")) ||
      url.username || url.password || url.search || url.hash) return [];
  const integrity = /(?:^|\s)(sha512|sha384|sha256)-([A-Za-z0-9+/=]+)(?:$|\s)/.exec(dist.integrity);
  if (!integrity) return [];
  const response = await fetch(url, { signal, headers, redirect: "error" });
  if (!response.ok) return [];
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash(integrity[1]).update(bytes).digest("base64") !== integrity[2]) return [];
  const notes: ReleaseNote[] = [];
  for await (const entry of entries(bytes)) {
    if (entry.type !== "File" || !/^package\/(?:changelog|changes|history|releases)(?:\.md|\.txt)?$/i.test(entry.path)) continue;
    const text = await entry.text();
    const headings = [...text.matchAll(/^(#{1,4})[ \t]+(.+)$/gm)];
    for (const [i, match] of headings.entries()) {
      const release = /(?:^|[\s[@])v?(\d+\.\d+\.\d+(?:-[\da-zA-Z.-]+)?)(?=$|[\s\])(:])/.exec(match[2])?.[1];
      if (!semver.valid(release) || semver.gt(release!, version)) continue;
      const next = headings.slice(i + 1).find(h => h[1].length <= match[1].length);
      const body = text.slice(match.index + match[0].length, next?.index ?? text.length).trim();
      if (body) notes.push({ version: release!, source: url.href, file: entry.path, heading: match[2], text: body });
    }
  }
  return notes;
}
