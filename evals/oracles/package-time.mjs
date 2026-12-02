import { subject } from "./subject.mjs";
const { launch } = await subject("packages/scheduler/launch.ts");
const waits = [];
for (const raw of [{}, { delay: 7 }, { delay: 0 }]) {
  const callback = () => {};
  launch(raw, (ms, task) => {
    if (task !== callback) throw new Error("Wrong job");
    waits.push(ms);
  }, callback);
}
console.log(JSON.stringify(waits));
