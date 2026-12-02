import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// The evaluator launches each probe from the isolated, committed subject.
export const subject = path => import(pathToFileURL(resolve(path)).href);
