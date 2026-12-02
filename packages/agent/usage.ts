import { createHash } from "node:crypto";
import type { Usage } from "@earendil-works/pi-ai";
import type { AgentTurn } from "../protocol/client.ts";

export function attemptKey(repo: string | undefined, revision: string, version: string, retryOf?: string) {
  return createHash("sha256").update(JSON.stringify([repo, revision, version, retryOf])).digest("hex");
}

// Pi zero-initializes usage before it has seen a usage event. A completions
// usage chunk sets reasoning (even to zero); a blank initial object does not.
export function turnMeters(api: string, usage: Usage): Partial<AgentTurn> & Pick<AgentTurn, "tokens"> {
  const cost = usage.cost.totalFromProvider === true ? { providerCostUsd: usage.cost.total } : {};
  const metered = usage.totalTokens > 0 || (api === "openai-completions" && usage.reasoning !== undefined);
  if (!metered) return { tokens: null, ...cost };
  return { tokens: usage.totalTokens, input: usage.input, output: usage.output,
    cacheRead: usage.cacheRead, cacheWrite: usage.cacheWrite, ...cost };
}
