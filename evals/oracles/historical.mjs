import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { subject } from "./subject.mjs";

const { fetchHead } = await subject("packages/git/remote.ts");
const work = mkdtempSync(resolve("../upstream-"));
const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
try {
  const origin = join(work, "full"), shallow = join(work, "short");
  mkdirSync(origin);
  git(origin, "init", "--template=", "-b", "main");
  for (const content of ["first", "second"]) {
    writeFileSync(join(origin, "note"), content);
    git(origin, "add", "note");
    git(origin, "-c", "user.name=Oracle", "-c", "user.email=oracle@example.invalid", "commit", "--no-gpg-sign", "-m", content);
  }
  // Local-path clone ignores depth; file:// uses Git's real transfer protocol.
  git(work, "clone", "--depth=1", "--", pathToFileURL(origin).href, shallow);
  if (git(shallow, "rev-parse", "--is-shallow-repository") !== "true") throw new Error("Expected shallow upstream");
  async function inspect(name, source) {
    const store = join(work, name);
    const head = git(source, "rev-parse", "HEAD");
    try {
      const result = await fetchHead(store, source, new AbortController().signal);
      const retained = git(store, "rev-parse", `refs/crawler/snapshots/${head}^{commit}`);
      return result.revision === head && retained === head ? "retained" : "wrong head";
    } catch (error) {
      // A setup error or an arbitrary exception is not evidence of this bug.
      if (error.code === 128 && /rev-parse refs\/crawler\/fetched\^\{commit\}/.test(error.cmd) &&
          /unknown revision|ambiguous argument/i.test(error.stderr)) return "fetched ref missing";
      throw error;
    }
  }
  console.log(JSON.stringify({ full: await inspect("full-store", origin), shallow: await inspect("shallow-store", shallow) }));
} finally { rmSync(work, { recursive: true, force: true }); }
