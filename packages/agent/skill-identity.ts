import { createHash } from "node:crypto";
import type { Finding } from "../plugin-api/index.ts";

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
