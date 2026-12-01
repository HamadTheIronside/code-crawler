import type { CheckRun, Finding } from "../protocol/client.ts";
export type { CheckRun, Citation, Finding } from "../protocol/client.ts";

export interface Snapshot {
  readonly revision: string;
  files(): readonly string[];
  read(path: string): string;
}

export interface Inspection extends Pick<CheckRun, "status" | "examined" | "diagnostics"> {
  findings: Finding[];
}

export interface Check {
  apiVersion: 1;
  id: string;
  version: string;
  triggers: readonly string[];
  inspect(snapshot: Snapshot, input?: { repo: string; retryOf?: string }): Inspection | Promise<Inspection>;
}
