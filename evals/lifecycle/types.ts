import type { CheckRun, Finding, Issue, ListWatches200Item } from "../../packages/protocol/client.ts";
import type { EvalProfile } from "../profiles.ts";
import type { Action, Contract, RevisionPlan } from "./fixture.ts";

export interface Revision extends RevisionPlan {
  sha: string;
  contracts: Contract[];
  sources: Record<string, string>;
}
export interface Job { revision: string; status: string; lastRun: string | null; attempts: number }
export interface Durable {
  jobs: Job[];
  runs: { id: string; revision: string; status: string }[];
  issues: number;
  findings: number;
}
export interface SourceReceipt { path: string; status: number; body: { text?: string; revision?: string; error?: string } }
export interface Stage {
  label: string;
  sha: string;
  action: Action;
  watch: ListWatches200Item | null;
  run: CheckRun | null;
  findings: Finding[];
  issues: Issue[];
  durable: Durable;
  checkEntries: number;
  sourceReceipts: SourceReceipt[];
}
export interface Trial {
  scenario: string;
  origin: "deterministic-worker" | "pi-worker";
  profile: Omit<EvalProfile, "cases"> | null;
  corpusVersion: string;
  build: string;
  revisions: Revision[];
  stages: Stage[];
}
export interface WorkerOptions { state: string; profile?: EvalProfile; agentDir?: string; interrupt: boolean }
