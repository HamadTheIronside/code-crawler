import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";

export function sourceLocation(input: string) {
  if (isAbsolute(input)) return resolve(input);
  if (/^[\w.-]+@[\w.-]+:[^\s]+$/.test(input)) return input;
  const url = new URL(input);
  const loopback = ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname);
  if ((!["https:", "ssh:", "file:"].includes(url.protocol) && !(url.protocol === "http:" && loopback)) ||
      url.password || url.search || url.hash || (url.protocol !== "ssh:" && url.username))
    throw new Error("Use host Git credentials rather than embedding them in the URL");
  return url.href;
}

const exec = promisify(execFile);
export async function gitRemote(directory: string, args: string[], signal: AbortSignal) {
  // Inherit host credential helpers and SSH agent, never read interactive input.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
  const { stdout } = await exec("git", ["--no-replace-objects", "-c", "credential.interactive=false",
    "-c", "protocol.ext.allow=never", "-C", directory, ...args], {
    signal, maxBuffer: Infinity, env: { ...env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never",
      GIT_SSH_COMMAND: "ssh -o BatchMode=yes -o StrictHostKeyChecking=yes", GIT_ASKPASS: "", SSH_ASKPASS_REQUIRE: "never" },
  });
  return stdout;
}

export async function fetchHead(directory: string, source: string, signal: AbortSignal) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const git = (args: string[]) => gitRemote(directory, args, signal);
  await git(["init", "--bare", "--template="]);
  const advertisement = await git(["ls-remote", "--symref", "--", source, "HEAD"]);
  const branch = /^ref: refs\/heads\/([^\t\n]+)\tHEAD$/m.exec(advertisement)?.[1];
  const advertised = /^([0-9a-f]{40,64})\tHEAD$/m.exec(advertisement)?.[1];
  if (!branch || !advertised) throw new Error("No default branch advertised");
  const retained = `refs/crawler/snapshots/${advertised}`;
  let local = false;
  try { await git(["show-ref", "--verify", "--quiet", retained]); local = true; }
  catch { signal.throwIfAborted(); }
  if (!local) {
    await git(["fetch", "--update-shallow", "--no-tags", "--no-recurse-submodules", "--", source, `+refs/heads/${branch}:refs/crawler/fetched`]);
    const current = (await git(["rev-parse", "refs/crawler/fetched^{commit}"])).trim();
    if (current !== advertised) throw new Error("Default branch moved during fetch");
    await git(["update-ref", retained, current]);
  }
  return { branch, revision: advertised };
}
