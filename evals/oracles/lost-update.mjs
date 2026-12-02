import { subject } from "./subject.mjs";
const { createLedger } = await subject("src/ledger.ts");
const gates = [];
const ledger = createLedger(() => new Promise(resolve => gates.push(resolve)));
const first = ledger.credit(4), next = ledger.credit(6);
gates[1](); await next;
gates[0](); await first;
console.log(JSON.stringify(ledger.balance()));
