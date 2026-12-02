import { execFileSync } from "node:child_process";
import type { Snapshot } from "../plugin-api/index.ts";

export function gitEnvironment(extraEnv: NodeJS.ProcessEnv = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
  return { ...env, GIT_TERMINAL_PROMPT: "0", ...extraEnv };
}

export function git(directory: string, args: string[], extraEnv: NodeJS.ProcessEnv = {}) {
  return execFileSync("git", ["--no-replace-objects", "-C", directory, ...args], {
    encoding: "utf8", maxBuffer: Infinity, stdio: ["ignore", "pipe", "pipe"],
    env: gitEnvironment(extraEnv),
  });
}

export function snapshot(directory: string, revision: string): Snapshot {
  if (!/^(?:[\da-f]{40}|[\da-f]{64})$/.test(revision)) throw new Error("Expected a full Git object ID");
  const blobs = new Map<string, string>();
  for (const entry of git(directory, ["ls-tree", "-rz", revision]).split("\0")) {
    const match = /^(100644|100755) blob ([a-f0-9]+)\t([\s\S]+)$/.exec(entry);
    if (match) blobs.set(match[3], match[2]);
  }
  const paths = Object.freeze([...blobs.keys()]);
  const contents = new Map<string, string>();
  return Object.freeze({
    revision, files: () => paths,
    read(path: string) {
      const oid = blobs.get(path);
      if (!oid) throw new Error("No regular file at that path in the inspected tree");
      let text = contents.get(oid);
      if (text === undefined) { text = git(directory, ["cat-file", "blob", oid]); contents.set(oid, text); }
      return text;
    },
  });
}
