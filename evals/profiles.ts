import { readFileSync } from "node:fs";
import { arr, compile, map, obj, opt, str } from "@earendil-works/pi-schema";
import type { PiSelection } from "../packages/agent/inspect.ts";

export interface EvalProfile extends PiSelection { name: string; cases?: string[] }
const text = str({ minLength: 1 });
const configuration = compile(obj({ profiles: map(obj({ provider: text, model: text, effort: opt(text),
  cases: opt(arr(text, { minItems: 1, uniqueItems: true })) })) }));

export function loadProfile(file: string, name: string): EvalProfile {
  const config: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!configuration.check(config)) throw new Error(`Invalid profiles: ${configuration.errors(config).map(e => `${e.path}: ${e.message}`).join("; ")}`);
  if (!Object.hasOwn(config.profiles, name)) throw new Error(`Unknown eval profile: ${name}`);
  return { name, ...config.profiles[name] };
}
