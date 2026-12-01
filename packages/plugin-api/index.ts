export interface Snapshot {
  readonly revision: string;
  files(): readonly string[];
  read(path: string): string;
}

export interface Citation {
  role: string;
  path: string;
  revision: string;
  start: number;
  end: number;
  excerpt: string;
}

export interface Finding {
  key: string;
  summary: string;
  tags: string[];
  claim: {
    kind: string;
    subject: { path: string; symbol: string };
    [fact: string]: unknown;
  };
  evidence: Citation[];
}

export interface Inspection {
  status: "completed" | "incomplete";
  examined: { path: string; symbol?: string; detail: string }[];
  diagnostics: string[];
  findings: Finding[];
}

export interface Check {
  apiVersion: 1;
  id: string;
  version: string;
  triggers: readonly string[];
  inspect(snapshot: Snapshot): Inspection | Promise<Inspection>;
}

export interface CheckRun extends Omit<Inspection, "findings"> {
  id: string;
  repo: string;
  revision: string;
  check: string;
  checkVersion: string;
}
