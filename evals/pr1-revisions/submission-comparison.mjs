import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";

export function stableFeedback(results) {
  return results.map(({toolCallId, timestamp, durationMs, ...response}) => response);
}
export function compareFeedback(before, after) {
  assert(isDeepStrictEqual(stableFeedback(before), stableFeedback(after)), "Ordinary tool feedback changed");
}
export function compareFindings(before, after) {
  const observation = ({key, ...fields}) => fields;
  assert(isDeepStrictEqual(before.map(observation), after.map(observation)), "Finding observation changed");
  assert(before.length <= 1, "The frozen population contains only singleton or empty reports");
  if (!before.length) return "empty";
  return before[0].key === after[0].key ? "unchanged" : "changed";
}
