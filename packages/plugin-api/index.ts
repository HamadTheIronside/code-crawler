import type { CheckRun, Finding } from "../protocol/client.ts";
import type { Interpretation, Relationship, SkillReceipt } from "../protocol/client.ts";
export type { CheckRun, Citation, Finding } from "../protocol/client.ts";

export interface Snapshot {
  readonly revision: string;
  files(): readonly string[];
  read(path: string): string;
}

export interface Inspection extends Pick<CheckRun, "status" | "examined" | "diagnostics" | "agent" | "executionFailed" | "eligibleFiles"> {
  findings: Finding[];
  /** Internal skill passage hashes, used to retain pre-discriminator issue IDs when saving. */
  skillPassages?: Map<string, string>;
  interpretations?: Interpretation[];
  tests?: ReturnTest[];
  corrections?: { key: string; evidence: Finding["evidence"] }[];
}

export interface ReturnTest { key: string; path: string; symbol: string; expectedType: string }

export interface Check {
  apiVersion: 1;
  id: string;
  version: string;
  model?: string;
  skill?: SkillReceipt;
  runtime?: "pi";
  triggers: readonly string[];
  inspect(snapshot: Snapshot, input?: { repo: string; retryOf?: string; relationships?: () => Relationship[] }): Inspection | Promise<Inspection>;
}
