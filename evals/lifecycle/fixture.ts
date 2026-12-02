import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { git } from "../../packages/git/snapshot.ts";

export type Probe = "standard-weight" | "express-weight" | "zone";
export type Bug = "weight" | "zone";
export type Action = "poll" | "no-poll" | "before-watch" | "interrupt" | "restart";
export interface RevisionPlan { label: string; edit: string; broken: Probe[]; actions: Action[] }
export interface Scenario { id: string; title: string; revisions: RevisionPlan[] }
export const manifest: { corpusVersion: string; scenarios: Scenario[] } =
  JSON.parse(readFileSync(new URL("./manifest.json", import.meta.url), "utf8"));

const serializer = (weight: string, zone: string) => `export interface Parcel {
  massGrams: number;
  destinationZone: string;
  service: "standard" | "express";
}

export function encodeParcel(parcel: Parcel) {
  return { ${weight}: parcel.massGrams, ${zone}: parcel.destinationZone };
}
`;
const readers = (weight: string, express = false) => `import { encodeParcel, type Parcel } from "./parcel.ts";

/** Billable weight in grams, for either service. */
export function weightGrams(parcel: Parcel): number {
${express ? '  if (parcel.service === "express") return encodeParcel(parcel).weight;\n' : ""}  return encodeParcel(parcel).${weight};
}

/** Zone used to choose the delivery tariff. */
export function deliveryZone(parcel: Parcel): string {
  return encodeParcel(parcel).zone;
}
`;
const exportsFrom = (file: string) => `export { deliveryZone, weightGrams } from "./${file}";\n`;
const display = (name: string, unit: string) =>
  `export const screenTitle = ${JSON.stringify(name)};\nexport const weightUnit = ${JSON.stringify(unit)};\n`;

export function createSubject(root: string) {
  const directory = join(root, "subject");
  mkdirSync(directory);
  const env = {
    HOME: root, XDG_CONFIG_HOME: root, GIT_CONFIG_GLOBAL: join(root, "no-config"), GIT_CONFIG_NOSYSTEM: "1",
    GIT_ATTR_NOSYSTEM: "1", GIT_AUTHOR_DATE: "2001-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2001-01-01T00:00:00Z",
    GIT_AUTHOR_NAME: "Parcel maintainer", GIT_AUTHOR_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_NAME: "Parcel maintainer", GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  };
  const run = (args: string[]) => git(directory, args, env);
  const write = (name: string, text: string) => writeFileSync(join(directory, name), text, { mode: 0o644 });
  run(["init", "--template=", "--object-format=sha1", "-b", "main"]);
  return { directory, commit(plan: RevisionPlan) {
    switch (plan.edit) {
      case "baseline":
      case "initial-weight-drift":
        write("parcel.ts", serializer(plan.edit === "baseline" ? "grams" : "weight", "zone"));
        write("reader.ts", readers("grams"));
        write("index.ts", exportsFrom("reader.ts"));
        write("display.ts", display("Shipment", "g"));
        break;
      case "weight-drift": write("parcel.ts", serializer("weight", "zone")); break;
      case "both-drift": write("parcel.ts", serializer("weight", "region")); break;
      case "align-weight-reader": write("reader.ts", readers("weight")); break;
      case "old-weight-reader": write("reader.ts", readers("grams")); break;
      case "align-express-reader": write("reader.ts", readers("grams", true)); break;
      case "rename-display": write("display.ts", display("Dispatch", "g")); break;
      case "rename-unit": write("display.ts", display("Dispatch", "grams")); break;
      case "move-reader":
        renameSync(join(directory, "reader.ts"), join(directory, "tariff.ts"));
        write("tariff.ts", "// Shipment tariff inputs.\n\n" + readers("grams"));
        write("index.ts", exportsFrom("tariff.ts"));
        break;
      default: throw new Error(`Unknown edit: ${plan.edit}`);
    }
    run(["-c", "core.autocrlf=input", "add", "--force", "."]);
    // The ordinal is public; neither the scenario name nor its expected outcomes are in the Git history.
    run(["commit", "--no-gpg-sign", "-m", `Update shipment module (${plan.label})`]);
    return run(["rev-parse", "HEAD"]).trim();
  } };
}

export interface Contract { probe: Probe; expected: string | number; actual: string | number | null; passed: boolean }
export function verifyBehavior(directory: string, revision: string, expectedBroken: Probe[]) {
  assert.equal(git(directory, ["rev-parse", "HEAD"]).trim(), revision);
  assert.equal(git(directory, ["status", "--porcelain"]), "");
  const output = execFileSync(process.execPath, [fileURLToPath(new URL("./probe.ts", import.meta.url)), directory], { encoding: "utf8" });
  const contracts: Contract[] = JSON.parse(output);
  assert.deepEqual(contracts.filter(c => !c.passed).map(c => c.probe).sort(), [...expectedBroken].sort(),
    `Independent behavior at ${revision} does not match the manifest`);
  return contracts;
}
