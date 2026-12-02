import { subject } from "./subject.mjs";
const { build } = await subject("src/build.ts");
const events = [];
const targets = [{name: "web", requires: ["api", "common"]}, {name: "api", requires: ["common"]}, {name: "common", requires: []}];
await build(targets, async name => { events.push(name); });
console.log(JSON.stringify(events));
