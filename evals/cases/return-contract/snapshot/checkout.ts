import { quote } from "./billing.ts";

export function due(): number {
  return quote().amount;
}
