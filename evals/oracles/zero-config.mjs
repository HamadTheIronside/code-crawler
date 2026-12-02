import { subject } from "./subject.mjs";
const { retryBudget } = await subject("src/queue.ts");
console.log(JSON.stringify([{}, { retries: 0 }, { retries: 1 }].map(retryBudget)));
