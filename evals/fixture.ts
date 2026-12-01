import { cpSync, mkdtempSync, rmSync, readdirSync, lstatSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git } from "../packages/git/snapshot.ts";

export function prepareFixture(input: string) {
  const root = mkdtempSync(join(tmpdir(), "crawler-trial-"));
  const directory = join(root, "subject");
  const env = {
    GIT_AUTHOR_NAME: "Fixture", GIT_COMMITTER_NAME: "Fixture",
    GIT_AUTHOR_EMAIL: "fixture@example.invalid", GIT_COMMITTER_EMAIL: "fixture@example.invalid",
    GIT_AUTHOR_DATE: "2001-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2001-01-01T00:00:00Z",
    GIT_CONFIG_GLOBAL: join(root, "no-config"), GIT_CONFIG_NOSYSTEM: "1",
    GIT_ATTR_NOSYSTEM: "1", HOME: root, XDG_CONFIG_HOME: root,
  };
  const close = () => rmSync(root, { recursive: true, force: true });
  try {
    cpSync(input, directory, { recursive: true, filter: source => {
      if (source.split(/[/\\]/).includes(".git") || lstatSync(source).isSymbolicLink())
        throw new Error("Fixture inputs must be regular files outside .git");
      return true;
    } });
    for (const entry of readdirSync(directory, { recursive: true, withFileTypes: true })) {
      if (entry.isFile()) chmodSync(join(entry.parentPath, entry.name), 0o644);
    }
    const run = (args: string[]) => git(directory, args, env);
    run(["init", "--template=", "--object-format=sha1", "-b", "main"]);
    run(["-c", "core.autocrlf=input", "add", "--force", "."]);
    run(["commit", "--no-gpg-sign", "-m", "Snapshot"]);
    return { root, directory, revision: run(["rev-parse", "HEAD"]).trim(), close };
  } catch (e) { close(); throw e; }
}
