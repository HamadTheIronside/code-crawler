import { subject } from "./subject.mjs";
const { restore } = await subject("src/session.ts");
const files = ['{"version":1,"path":"index.md"}', '{"version":2,"tabs":["index.md","draft.md"]}'];
console.log(JSON.stringify(files.map(file => restore(JSON.parse(file)))));
