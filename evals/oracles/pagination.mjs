import { subject } from "./subject.mjs";
const { listEntries } = await subject("src/catalog.ts");
const collect = token => listEntries(async cursor => cursor === undefined
  ? { entries: ["header"], next: token } : { entries: ["tail"] });
console.log(JSON.stringify({ ordinary: await collect("n2"), empty: await collect("") }));
