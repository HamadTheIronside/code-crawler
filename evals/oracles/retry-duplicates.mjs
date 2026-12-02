import { subject } from "./subject.mjs";
const { deliver } = await subject("src/delivery.ts");
let sequence = 0, calls = 0;
const inbox = new Map();
await deliver({ id: "m", text: "hello" }, { async send(key, text) {
  inbox.set(key, text);
  if (++calls === 1) throw new Error("Acknowledgement lost");
} }, () => String(++sequence));
console.log(JSON.stringify({ calls, writes: [...inbox.values()] }));
