// Executed outside the inspected tree. No issue, check, finding or label enters the runtime oracle.
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const { deliveryZone, weightGrams } = await import(pathToFileURL(resolve(process.argv[2], "index.ts")).href);
const standard = { massGrams: 275, destinationZone: "North", service: "standard" };
const express = { massGrams: 910, destinationZone: "West", service: "express" };
const probes = [
  { probe: "standard-weight", expected: 275, actual: weightGrams(standard) },
  { probe: "express-weight", expected: 910, actual: weightGrams(express) },
  { probe: "zone", expected: "West", actual: deliveryZone(express) },
];
console.log(JSON.stringify(probes.map(p => ({ ...p, passed: Object.is(p.actual, p.expected), actual: p.actual ?? null }))));
