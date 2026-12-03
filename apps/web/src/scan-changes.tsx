import { useState } from "react";
import { getScanChanges, type ScanIssueChange, type ScanReceipt } from "../../../packages/protocol/client.ts";
import { result, useRead } from "./data.ts";
import { Evidence } from "./evidence.tsx";

const labels = { new: "New", "still-open": "Still open", corrected: "Corrected", unconfirmed: "Needs recheck", "seen-again": "Seen again" };
function Receipt({ label, scan }: { label: string; scan: ScanReceipt }) {
  const text = `${label} ${scan.revision.slice(0, 9)}`;
  return <span>{scan.run ? <a className="text-action" title={scan.revision} href={`/v1/check-runs/${encodeURIComponent(scan.run)}`}
    target="_blank" rel="noreferrer">{text}</a> : <span title={scan.revision}>{text}</span>} · {scan.status}</span>;
}
function ChangedIssue({ repo, item }: { repo: string; item: ScanIssueChange }) {
  const [open, setOpen] = useState(false);
  return <details onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="py-row-gap wrap-anywhere"><strong>{labels[item.kind]}</strong> · {item.summary}</summary>
    {open && <div className="stack">
      {item.tags.length > 0 && <p className="field-hint">Tags: {item.tags.join(", ")}</p>}
      {item.before.length > 0 && <section className="stack"><h4>Earlier evidence</h4><Evidence repo={repo} citations={item.before}/></section>}
      {item.after.length > 0 && <section className="stack"><h4>{item.kind === "corrected" ? "Correction evidence" : "Current evidence"}</h4>
        <Evidence repo={repo} citations={item.after}/></section>}
      {item.kind === "unconfirmed" && <p>Not reported at this revision. No correction was confirmed.</p>}
      {!item.before.length && !item.after.length && <p>No source citations were saved for this issue.</p>}
    </div>}
  </details>;
}
export function ScanChanges({ repo, head, generation }: { repo: string; head: string | null; generation: number }) {
  const { data, error } = useRead(`${repo}:${head}`, generation, signal => result(getScanChanges({ repo }, { signal })));
  const [expanded, setExpanded] = useState(false);
  const compared = data?.checks.filter(c => c.status === "compared") ?? [];
  const partial = data?.checks.filter(c => c.status === "partial").length ?? 0;
  const counts = { new: 0, "still-open": 0, corrected: 0, unconfirmed: 0, "seen-again": 0 };
  for (const check of compared) for (const item of check.items) counts[item.kind]++;
  return <section className="panel panel-inset stack" aria-labelledby="scan-changes-title">
    <h2 id="scan-changes-title">Since the previous scan</h2>
    {error ? <p role="alert">Could not read the scan comparison: {error}</p> : !data ? <p>Reading saved checks…</p> :
      !data.revision ? <p>Waiting for the first watched revision.</p> : <>
        {!!compared.length && <div className="wrap font-medium tabular-nums">
          {(Object.keys(counts) as (keyof typeof counts)[]).filter(k => counts[k] || ["new", "still-open", "corrected"].includes(k))
            .map(k => <span key={k}>{counts[k]} {labels[k].toLowerCase()}</span>)}
        </div>}
        {!data.previousRevision && <p>First saved scan. Findings are the baseline; no earlier comparison is available.</p>}
        {partial > 0 && <p>{partial} {partial === 1 ? "check has" : "checks have"} incomplete comparison coverage. Counts include only comparable checks.</p>}
        {!data.checks.length && <p>No active Git-triggered checks have saved work for this revision.</p>}
        <details onToggle={e => setExpanded(e.currentTarget.open)}><summary className="text-action">Compare saved scans</summary>
          {expanded && <div className="stack pt-control-inset">
            <p className="field-hint">{data.basis === "saved-order" ?
              "Older history: the comparison uses the preceding distinct revision in saved job order." :
              "Each active Git-triggered check compares its completed runs at the same version on consecutive distinct watched heads."}
              {" "}Unchanged polls and retries do not advance the baseline. Package release checks run separately.</p>
            {data.checks.map(c => <section key={`${c.check}:${c.version}`} className="evidence stack">
              <h3>{c.check}</h3>
              <p className="wrap field-hint">{c.previous && <Receipt label="Previous" scan={c.previous}/>}<Receipt label="Current" scan={c.current}/></p>
              {c.status === "partial" ? <p>No transitions reported: both revisions need a completed run of this check version.</p> :
                c.status === "compared" && !c.items.length ? <p>No issues to compare for this check.</p> :
                  c.items.map(item => <ChangedIssue key={item.issue} repo={repo} item={item}/>)}
            </section>)}
          </div>}
        </details>
      </>}
  </section>;
}
