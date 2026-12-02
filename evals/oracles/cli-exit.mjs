import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
const file = resolve("../sample.txt");
writeFileSync(file, "one\ntwo\n");
const run = name => {
  const { status, stdout, stderr, error } = spawnSync(process.execPath, ["src/main.ts", name], { encoding: "utf8" });
  if (error || status === null) throw error ?? new Error("CLI did not exit normally");
  return { status, stdout: stdout.trim(), readError: stderr.includes("ENOENT") };
};
console.log(JSON.stringify({ present: run(file), absent: run(file + ".missing") }));
