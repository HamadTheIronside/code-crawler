export interface QueueOptions {
  /** Number of retries after a failed delivery; omit to use three. */
  retries?: number;
}

export function retryBudget(options: QueueOptions) {
  return options.retries ?? 3;
}
