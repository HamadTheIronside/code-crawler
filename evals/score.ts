import { isDeepStrictEqual as equal } from "node:util";
import type { CheckRun, Finding } from "../packages/plugin-api/index.ts";

export const scorerVersion = "2";
export interface Anchor { role: string; path: string; text: string }
export interface Label {
  schemaVersion: 1;
  labelVersion: string;
  labeling: "exhaustive" | "partial";
  localOnly: boolean;
  check: string;
  testFiles: string[];
  issues: { id: string; claim: Finding["claim"]; anchors: Anchor[] }[];
}
export interface Observation {
  revision: string;
  run: CheckRun;
  findings: Finding[];
  sources: Record<string, string>;
  contractTest?: { status: number | null };
}

function grounded(anchors: Anchor[], finding: Finding, observation: Observation) {
  // Match exact source spans at this revision, independently of report wording and line numbers.
  const supported = new Set<number>();
  for (const cite of finding.evidence) {
    const source = observation.sources[cite.path];
    if (typeof source !== "string" || cite.revision !== observation.revision) return false;
    const lines = source.split("\n");
    if (!Number.isInteger(cite.start) || !Number.isInteger(cite.end) || cite.start < 1 ||
        cite.end < cite.start || cite.end > lines.length) return false;
    const excerpt = lines.slice(cite.start - 1, cite.end).join("\n");
    if (excerpt !== cite.excerpt) return false;
    const index = anchors.findIndex(a => {
      if (a.role !== cite.role || a.path !== cite.path || excerpt.trim() !== a.text.trim()) return false;
      // Repeated text cannot distinguish two symbols. Require a larger unique label span.
      const span = cite.end - cite.start + 1;
      return !lines.some((_, i) => i !== cite.start - 1 &&
        lines.slice(i, i + span).join("\n").trim() === a.text.trim() && i + span <= lines.length);
    });
    if (index < 0) return false;
    supported.add(index);
  }
  return supported.size === anchors.length;
}

export function score(label: Label, obs: Observation) {
  const result = {
    incomplete: obs.run.status !== "completed" || obs.run.check !== label.check ||
      obs.run.revision !== obs.revision || !obs.run.examined.length ||
      (obs.contractTest !== undefined && obs.contractTest.status !== 0) ||
      label.issues.some(i => !obs.run.examined.some(e => e.path === i.claim.subject.path)),
    hits: [] as string[], grounded: [] as string[], missed: [] as string[],
    duplicates: [] as string[], falseAlarms: [] as string[], unsupported: [] as string[],
    unjudged: [] as string[],
  };
  if (result.incomplete) return result;
  const used = new Set<number>();
  for (const issue of label.issues) {
    const matches = obs.findings.map((f, index) => ({ f, index }))
      .filter(({ f, index }) => !used.has(index) && equal(f.claim, issue.claim))
      .map(m => ({ ...m, grounded: grounded(issue.anchors, m.f, obs) }))
      .sort((a, b) => Number(b.grounded) - Number(a.grounded));
    if (!matches.length) { result.missed.push(issue.id); continue; }
    result.hits.push(issue.id);
    if (matches[0].grounded) result.grounded.push(issue.id);
    for (const [rank, m] of matches.entries()) {
      used.add(m.index);
      if (rank) result.duplicates.push(m.f.key);
      if (!m.grounded) result.unsupported.push(m.f.key);
    }
  }
  for (const [i, f] of obs.findings.entries()) {
    if (!used.has(i)) {
      if (label.labeling === "partial") result.unjudged.push(f.key);
      else result.falseAlarms.push(f.key);
    }
  }
  return result;
}
