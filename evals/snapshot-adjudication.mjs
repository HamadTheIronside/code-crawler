import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({ options: { out: { type: "string" } }, allowPositionals: true });
if (!values.out || !positionals.length) throw new Error("Usage: node evals/snapshot-adjudication.mjs --out NEW_PRIVATE_DIR HISTORIES_OR_TRIAL_DIR...");
const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const packets = new Map(), index = [];
for (const input of positionals) {
  const paths = statSync(input).isDirectory()
    ? readdirSync(input, { recursive: true, withFileTypes: true })
      .filter(e => e.isFile() && e.name === "record.json").map(e => join(e.parentPath, e.name))
    : [input];
  for (const path of paths) {
    const text = readFileSync(path, "utf8").trim();
    const rows = path.endsWith(".jsonl") ? text.split("\n").filter(Boolean).map(s => JSON.parse(s)) : [JSON.parse(text)];
    for (const row of rows) {
      for (const { issueId, findingKey } of row.score.needsAdjudication ?? []) {
        if (row.run.status !== "completed" || row.score.incomplete || row.contractTest.status !== 0)
          throw new Error("Ineligible incomplete record in pending queue");
        const issue = row.label.issues.find(i => i.id === issueId);
        const finding = row.findings.find(f => f.key === findingKey);
        if (!issue?.propositions || !finding) throw new Error("Unresolved pending candidate reference");
        const id = hash([row.run.id, row.revision, row.corpusVersion, row.scorerVersion, issueId, findingKey]);
        const packet = { id, revision: row.revision, required: issue.propositions.map(p => p.fact),
          subject: issue.claim.subject, anchors: issue.anchors, claim: finding.claim, citations: finding.evidence, sources: row.sources };
        if (packets.has(id)) {
          if (hash(packets.get(id)) !== hash(packet)) throw new Error("Conflicting copies of a candidate");
          continue;
        }
        packets.set(id, packet);
        // Public summaries identify the key by its raw UTF-8 bytes, not its JSON representation.
        const findingKeyDigest = "sha256:" + createHash("sha256").update(findingKey, "utf8").digest("hex");
        index.push({ id, path: resolve(path), run: row.run.id, revision: row.revision,
          corpusVersion: row.corpusVersion, scorerVersion: row.scorerVersion, issueId, findingKeyDigest });
      }
    }
  }
}
const output = resolve(values.out);
if (existsSync(output)) throw new Error("Refusing to overwrite an existing review");
mkdirSync(dirname(output), { recursive: true, mode: 0o700 });
mkdirSync(output, { mode: 0o700 });
mkdirSync(join(output, "packets"), { mode: 0o700 });
const save = (path, data) => writeFileSync(path, JSON.stringify(data, null, 2) + "\n", { mode: 0o600, flag: "wx" });
for (const [id, packet] of packets) save(join(output, "packets", id + ".json"), packet);
save(join(output, "operator-index.json"), index);
console.log(`Wrote ${packets.size} private packet(s); give each reviewer only its individual packet and evals/benchmark/review.md.`);
