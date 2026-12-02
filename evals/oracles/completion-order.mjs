import { subject } from "./subject.mjs";
const { createSearch } = await subject("src/search.ts");
const pending = new Map();
const view = createSearch(query => new Promise(resolve => pending.set(query, resolve)));
const first = view.search("jan"), second = view.search("feb");
pending.get("feb")(["February"]); await second;
const initial = view.results();
pending.get("jan")(["January"]); await first;
console.log(JSON.stringify({ initial, final: view.results() }));
