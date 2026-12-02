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

function namesPartOf(excerpt: string, literal: string) {
  if (excerpt.trim() === literal) return false;
  for (let start = excerpt.indexOf(literal); start !== -1; start = excerpt.indexOf(literal, start + 1)) {
    const end = start + literal.length;
    // Two UTF-16 code units on either side are enough to check a Unicode letter.
    const before = excerpt.slice(Math.max(0, start - 2), start);
    const after = excerpt.slice(end, end + 2);
    if (!/[\p{L}\p{M}\p{N}_]$/u.test(before) && !/^[\p{L}\p{M}\p{N}_]/u.test(after)) return true;
  }
  return false;
}

// Only a literal named in the claim and grounded *within* a cited passage
// narrows the target. Diagnoses and suggested remedies do not name the target.
export function skillFactKey(check: string, passage: string, claim: Finding["claim"], evidence: Finding["evidence"], qualifyEmpty = false) {
  const { kind, subject, actual, promised, fix, ...facts } = claim;
  const literals = new Set<string>();
  function collect(value: unknown) {
    if (value !== null && typeof value === "object") {
      Object.values(value).forEach(collect);
    } else if (typeof value === "string" || typeof value === "number") {
      const literal = String(value).trim();
      if (literal && evidence.some(({ excerpt }) => namesPartOf(excerpt, literal))) literals.add(literal);
    }
  }
  collect(facts);
  if (!qualifyEmpty && !literals.size) return `${check}:${passage}`;
  const digest = createHash("sha256").update(JSON.stringify([passage, [...literals].sort()])).digest("hex");
  return `${check}:${digest}`;
}
