import { isUtf8 } from "node:buffer";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { redact, reportableSource } from "../core/redact.ts";
import type { DiffFile, SourceDiff } from "../protocol/client.ts";
import { gitEnvironment } from "./snapshot.ts";

const exec = promisify(execFile);
const fullOid = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const regular = /^(?:100644|100755)$/;
const diffBytes = 1024 * 1024;
export class SourceError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

// Only inspect local objects. Never consult a worktree file, textconv driver or remote.
async function objectGit(directory: string, ...args: string[]) {
  return (await exec("git", ["--no-replace-objects", "--literal-pathspecs", "-C", directory, ...args], {
    encoding: "buffer", maxBuffer: Infinity, env: gitEnvironment({ GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "", LC_ALL: "C" }),
  })).stdout;
}

function checkLocation(revision: string, path: string) {
  if (!fullOid.test(revision) || !path || path.includes("\0") || !reportableSource(path))
    throw new SourceError(404, "Source unavailable at recorded revision");
}

async function entry(directory: string, revision: string, path: string) {
  const record = (await objectGit(directory, "ls-tree", "-z", revision, "--", path)).toString();
  const match = /^([0-7]+) blob ([a-f0-9]+)\t([^\0]+)\0$/.exec(record);
  if (!match || match[3] !== path || !regular.test(match[1])) throw new SourceError(404, "No regular file at that path in the recorded revision");
  return { mode: match[1], oid: match[2], path };
}

async function readBlob(directory: string, oid: string, maxBytes?: number) {
  if (maxBytes !== undefined && Number((await objectGit(directory, "cat-file", "-s", oid)).toString()) > maxBytes)
    throw new SourceError(413, `File exceeds the ${maxBytes.toLocaleString("en-US")}-byte preview budget.`);
  const buffer = await objectGit(directory, "cat-file", "blob", oid);
  if (maxBytes !== undefined && (buffer.includes(0) || !isUtf8(buffer)))
    throw new SourceError(415, "Binary or non-UTF-8 file; no text preview.");
  const raw = buffer.toString();
  const text = redact(raw);
  // A redacted multiline key at EOF can end in placeholder newlines. Preserve
  // the last physical line in previews so Git's final hunk indexes still match.
  return maxBytes !== undefined && text.endsWith("\n") && !raw.endsWith("\n") ? text + "[redacted]" : text;
}

export async function readSource(directory: string, revision: string, path: string, maxBytes?: number) {
  checkLocation(revision, path);
  const { oid } = await entry(directory, revision, path);
  return { path, revision, text: await readBlob(directory, oid, maxBytes) };
}

type Side = { path: string; mode: string; oid: string };
type Change = { status: "added" | "deleted" | "renamed" | "modified"; before?: Side; after?: Side };

// Parse Git's NUL-delimited raw records (including both paths of a rename).
function findChange(raw: string, path: string): Change | undefined {
  const fields = raw.split("\0");
  let fromOldPath: Change | undefined;
  for (let i = 0; i < fields.length && fields[i];) {
    const [oldMode, newMode, oldOid, newOid, flag] = fields[i++].slice(1).split(" ");
    const oldPath = fields[i++], newPath = flag.startsWith("R") ? fields[i++] : oldPath;
    if (newPath !== path && oldPath !== path) continue;
    const change: Change = {
      status: flag === "A" ? "added" : flag === "D" ? "deleted" : flag.startsWith("R") ? "renamed" : "modified",
      before: flag === "A" ? undefined : { path: oldPath, mode: oldMode, oid: oldOid },
      after: flag === "D" ? undefined : { path: newPath, mode: newMode, oid: newOid },
    };
    if (change.after?.path === path) return change;
    fromOldPath = change;
  }
  return fromOldPath;
}

function metadata(side?: Side): DiffFile | undefined {
  return side && { path: side.path, mode: side.mode };
}

// Retain Git's coordinates, not its raw patch text (which may contain secrets).
function readHunks(patch: string): SourceDiff["hunks"] {
  const hunks: SourceDiff["hunks"] = [];
  let current: SourceDiff["hunks"][number] | undefined;
  for (const line of patch.split("\n")) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (header) {
      current = { oldStart: Number(header[1]), newStart: Number(header[2]), operations: "" };
      hunks.push(current);
    } else if (current && /^[ +\-]/.test(line)) current.operations += line[0];
  }
  return hunks;
}

export async function readSourceDiff(directory: string, revision: string, path: string): Promise<SourceDiff> {
  checkLocation(revision, path);
  const header = (await objectGit(directory, "cat-file", "commit", revision)).toString().split("\n\n", 1)[0];
  const baseRevision = /^parent ([0-9a-f]+)$/m.exec(header)?.[1] ?? null;
  const result = { path, revision, baseRevision, hunks: [] };
  if (!baseRevision) {
    await entry(directory, revision, path);
    return { ...result, status: "no-parent", detail: "This recorded commit has no parent." };
  }
  try { await objectGit(directory, "cat-file", "-e", `${baseRevision}^{commit}`); }
  catch { return { ...result, status: "base-unavailable", detail: "The first parent is not available in the local Git history." }; }

  const raw = await objectGit(directory, "diff-tree", "--no-commit-id", "-r", "--raw", "-z", "-M", "--no-abbrev", baseRevision, revision);
  const change = findChange(raw.toString(), path);
  if (!change) {
    const file = metadata(await entry(directory, revision, path));
    return { ...result, status: "unchanged", before: file, after: file, detail: "This file did not change in the recorded commit." };
  }
  const { before, after, status } = change;
  const sides = [before, after].filter((side): side is Side => !!side);
  for (const side of sides) checkLocation(revision, side.path);
  const diff: SourceDiff = { ...result, status, before: metadata(before), after: metadata(after) };
  if (sides.some(side => !regular.test(side.mode)))
    return { ...diff, detail: "One side is not a regular file; no text comparison." };
  if (before && after && before.oid === after.oid)
    return { ...diff, detail: "File content is identical on both sides." };
  try {
    const [oldText, newText] = await Promise.all([before && readBlob(directory, before.oid, diffBytes),
      after && readBlob(directory, after.oid, diffBytes)]);
    if (diff.before) diff.before.text = oldText;
    if (diff.after) diff.after.text = newText;
  } catch (e) {
    if (e instanceof SourceError) return { ...diff, detail: e.message };
    throw e;
  }
  if (before && after) {
    const patch = await objectGit(directory, "-c", "diff.suppressBlankEmpty=false", "diff", "--no-color", "--no-ext-diff", "--no-textconv", "--text",
      "--unified=3", "--output-indicator-new=+", "--output-indicator-old=-", "--output-indicator-context= ",
      before.oid, after.oid, "--");
    diff.hunks = readHunks(patch.toString());
  } else {
    const text = (diff.after?.text ?? diff.before?.text)!;
    const count = text.split("\n").length - Number(!text || text.endsWith("\n"));
    if (count) diff.hunks.push({ oldStart: before ? 1 : 0, newStart: after ? 1 : 0, operations: (before ? "-" : "+").repeat(count) });
    else diff.detail = "The file is empty.";
  }
  return diff;
}
