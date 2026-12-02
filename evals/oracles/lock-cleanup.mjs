import { subject } from "./subject.mjs";
const { exportOnce } = await subject("src/export.ts");
const tryExport = async (name, write) => {
  try { await exportOnce(name, write); return "written"; }
  catch (error) { return error.message; }
};
const first = await tryExport("q2", async () => { throw new Error("Disk full"); });
const retry = await tryExport("q2", async () => {});
const other = await tryExport("q3", async () => {});
console.log(JSON.stringify({ first, retry, other }));
