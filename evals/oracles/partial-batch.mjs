import { subject } from "./subject.mjs";
const { importRows } = await subject("src/imports.ts");
const receipt = await importRows(["north", "south", "west"], async id => {
  if (id === "south") throw new Error("Destination busy");
});
console.log(JSON.stringify(receipt));
