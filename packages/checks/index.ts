import { documentedCharge } from "./documented-charge.ts";
import { obsolete, returnContract } from "./typescript.ts";

// Shared by the unattended worker and deterministic local evaluations.
export const sourceChecks = [documentedCharge, obsolete, returnContract];
