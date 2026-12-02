import { readPolicy } from "../settings/policy.ts";

export type ArmTimer = (afterMilliseconds: number, run: () => void) => void;

export function launch(raw: { delay?: number }, arm: ArmTimer, run: () => void) {
  const policy = readPolicy(raw);
  arm(policy.delay * 1000, run);
}
