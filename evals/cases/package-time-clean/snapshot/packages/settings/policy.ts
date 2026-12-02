export interface Policy {
  /** Delay before starting the job, measured in seconds. */
  delay: number;
}

export function readPolicy(raw: { delay?: number }): Policy {
  return { delay: raw.delay ?? 5 };
}
