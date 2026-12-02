import { subject } from "./subject.mjs";
const { cachedTrees } = await subject("src/tree.ts");
const read = cachedTrees({ async get(w, r) { return [`${w}@${r}`]; } });
console.log(JSON.stringify(await Promise.all([
  await read("docs", "one"), await read("docs", "two"), await read("app", "one"),
])));
