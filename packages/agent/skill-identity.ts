import { createHash } from "node:crypto";
import type { Finding, Snapshot } from "../plugin-api/index.ts";

// Keep the pre-discriminator passage hash byte-for-byte, including the ordinal
// that distinguishes identical passages repeated in the same file.
export function skillPassage(snapshot: Snapshot, claim: Finding["claim"], citations: Finding["evidence"]) {
  const inSubject = citations.filter(c => c.path === claim.subject.path);
  const [anchor] = (inSubject.length ? inSubject : [...citations]).sort((a, b) =>
    (a.end - a.start) - (b.end - b.start) || a.path.localeCompare(b.path) || a.start - b.start);
  const preceding = snapshot.read(anchor.path).split("\n").slice(0, anchor.start - 1);
  const passage = anchor.excerpt.split("\n");
  let ordinal = 0;
  for (let i = 0; i < preceding.length; i++) {
    if (preceding[i] === passage[0] && passage.every((line, j) => line === preceding[i + j])) ordinal++;
  }
  return createHash("sha256").update(JSON.stringify([claim.kind.toLowerCase().replace(/[\s_-]+/g, "-"),
    claim.subject.path, claim.subject.symbol, anchor.path, anchor.excerpt, ordinal])).digest("hex");
}

// Keep JSON types, punctuation and array order; object member order has no meaning.
function sortedObjects(_key: string, value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, (value as Record<string, unknown>)[key]]));
}

export function skillFactKey(check: string, passage: string, claim: Finding["claim"], qualifyEmpty = false) {
  const { kind, subject, ...facts } = claim; // Already part of the passage identity.
  if (!qualifyEmpty && !Object.keys(facts).length) return `${check}:${passage}`;
  const digest = createHash("sha256").update(JSON.stringify([passage, facts], sortedObjects)).digest("hex");
  return `${check}:${digest}`;
}
