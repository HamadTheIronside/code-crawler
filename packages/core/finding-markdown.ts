import type { Citation, Issue } from "../protocol/client.ts";
import { redact, reportableSource } from "./redact.ts";

const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

// Free text comes from checks and committed excerpts, including older records
// written before the current reporting filter. Neither is trusted Markdown.
function shareText(value: string) {
  return redact(value)
    .replace(/-----BEGIN [^\n]*PRIVATE KEY-----[\s\S]*/g, "[redacted private key]")
    .replace(/(?:[a-z][\w+.-]*:\/\/|git@[\w.-]+:)\S+/gi, "[URL omitted]")
    .replace(/(^|[\s("'`=:[>])(?:~[\w.-]*\/|[a-z]:[\\/]|\\\\|\/(?=[\w.~%-]))[^\n]*/gim, "$1[path omitted]")
    .replace(/\b(?:gh[pousr]_|github_pat_|sk-|xox[baprs]-|glpat-|npm_)[a-z0-9_-]+/gi, "[redacted]")
    .replace(/(\b[\w.-]*(?:token|secret|password|api[_-]?key)\b["']?\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;}]+)/gi, "$1[redacted]")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ");
}

function safePath(value: string | undefined) {
  if (!value || !value.isWellFormed() || value.includes("\\") || /[:\r\n]/.test(value) ||
      value.startsWith("~") || !reportableSource(value) || shareText(value) !== value) return;
  if (value.split("/").some(part => !part || part === "." || part === ".." || part.toLowerCase() === ".git")) return;
  return value;
}

// Only construct URLs for known forge layouts and simple repository slugs.
// Never echo an unrecognized source or consult a checkout's current remotes.
function blobBase(source: string) {
  const match = /^(?:https:\/\/|ssh:\/\/git@|git@)(github\.com|gitlab\.com|bitbucket\.org)(?:\/|:)([\w.-]+(?:\/[\w.-]+)+?)\/?$/i.exec(source);
  if (!match) return;
  const host = match[1].toLowerCase(), parts = match[2].replace(/\.git$/i, "").split("/");
  if ((host !== "gitlab.com" && parts.length !== 2) || parts.some(p => !p || p === "." || p === ".." || shareText(p) !== p)) return;
  const layout = host === "github.com" ? "blob" : host === "gitlab.com" ? "-/blob" : "src";
  return { host, url: `https://${host}/${parts.join("/")}/${layout}` };
}

function longest(text: string, marker: RegExp) {
  let length = 0;
  for (const match of text.matchAll(marker)) length = Math.max(length, match[0].length);
  return length;
}

function block(text: string) {
  const fence = "`".repeat(Math.max(3, longest(text, /`+/g) + 1));
  return `${fence}\n${text}\n${fence}`;
}

function inline(text: string) {
  const ticks = "`".repeat(longest(text, /`+/g) + 1);
  return `${ticks} ${text.replace(/\s+/g, " ")} ${ticks}`;
}

function evidence(citations: Citation[], revision: string, base: ReturnType<typeof blobBase>) {
  const parts: string[] = [];
  for (const c of citations ?? []) {
    const path = safePath(c?.path);
    if (!path) { parts.push("Source location withheld."); continue; }
    const lines = Number.isSafeInteger(c.start) && c.start > 0 && Number.isSafeInteger(c.end) && c.end >= c.start;
    const range = lines ? `:${c.start}${c.end === c.start ? "" : `–${c.end}`}` : "";
    let location = inline(path + range);
    if (base && oid.test(c.revision)) {
      const encoded = path.split("/").map(part => encodeURIComponent(part).replace(/[!'()*]/g,
        char => "%" + char.charCodeAt(0).toString(16).toUpperCase())).join("/");
      const first = base.host === "bitbucket.org" ? "#lines-" : "#L";
      const separator = base.host === "github.com" ? "-L" : base.host === "gitlab.com" ? "-" : ":";
      const anchor = lines ? `${first}${c.start}${c.end === c.start ? "" : separator + c.end}` : "";
      location += ` · [View source](${base.url}/${c.revision}/${encoded}${anchor})`;
    }
    if (c.revision !== revision) location += oid.test(c.revision) ? ` · commit ${inline(c.revision)}` : " · citation commit unavailable";
    if (c.role) location = `${inline(shareText(c.role))} · ${location}`;
    parts.push(location, c.excerpt ? block(shareText(c.excerpt)) : "No excerpt recorded.");
  }
  return parts.length ? parts.join("\n\n") : "No source citations recorded.";
}

export function findingMarkdown(issue: Issue, source: string) {
  const { finding, lastSeen, correctedAt } = issue, { claim } = finding;
  const summary = shareText(finding.summary || "No summary recorded.");
  const base = blobBase(source);
  const text = ["## Finding", /^[\p{L}\d][\p{L}\d ,.;:'’$%()-]*$/u.test(summary) ? summary : block(summary),
    `Status: ${issue.status}`, `Inspected commit: ${oid.test(lastSeen) ? inline(lastSeen) : "unavailable"}`];
  const path = safePath(claim?.subject?.path);
  if (path) text.push(`Subject: ${inline(path)}${claim.subject.symbol ? " · " + inline(shareText(claim.subject.symbol)) : ""}`);
  // Keep the meaningful, portable claim fields. A plugin's arbitrary nested
  // data can include release archives, private configuration and command logs.
  for (const [label, value] of Object.entries({ Kind: claim?.kind, Promised: claim?.promised, Observed: claim?.actual,
    Callee: claim?.callee, Property: claim?.property, Latest: claim?.latest })) {
    if (typeof value === "string" && value) text.push(`${label}: ${inline(shareText(value))}`);
  }
  const documented = claim?.documented as { unit?: string; value?: number } | undefined;
  const example = claim?.example as { input?: number; documentedResult?: number; implementedResult?: number } | undefined;
  if (Number.isFinite(documented?.value) && typeof documented?.unit === "string")
    text.push(`Documented: ${inline(`${documented.value} ${shareText(documented.unit)}`)}`);
  if (example && [example.input, example.documentedResult, example.implementedResult].every(Number.isFinite))
    text.push(`At input ${example.input}, the documented result is ${example.documentedResult}; the implementation returns ${example.implementedResult}.`);
  text.push("### Evidence", evidence(finding.evidence, lastSeen, base));
  if (correctedAt) text.push("### Recorded correction", `Correction commit: ${oid.test(correctedAt) ? inline(correctedAt) : "unavailable"}`,
    evidence(issue.resolutionEvidence, correctedAt, base));
  return text.join("\n\n");
}
