import { compare, readHistory } from "./history.ts";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({ options: { mode: { type: "string", default: "builds" } }, allowPositionals: true });
const [before, after] = positionals;
if (positionals.length !== 2 || (values.mode !== "builds" && values.mode !== "profiles"))
  throw new Error("Usage: npm run compare -- [--mode builds|profiles] BEFORE.jsonl AFTER.jsonl");
console.log(JSON.stringify(compare(readHistory(before), readHistory(after), values.mode), null, 2));
