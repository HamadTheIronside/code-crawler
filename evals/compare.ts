import { compare, readHistory } from "./history.ts";

const [before, after] = process.argv.slice(2);
if (!before || !after) throw new Error("Usage: npm run compare -- BEFORE.jsonl AFTER.jsonl");
console.log(JSON.stringify(compare(readHistory(before), readHistory(after)), null, 2));
