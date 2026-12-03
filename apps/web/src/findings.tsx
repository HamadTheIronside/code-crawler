import { useState, type ReactNode } from "react";
import { editTag, type FindingClaim, type Issue } from "../../../packages/protocol/client.ts";
import { FindingRow } from "./components.tsx";
import { CopyFinding } from "./copy-finding.tsx";
import { Evidence } from "./evidence.tsx";
import { result } from "./data.ts";
import { Input } from "./ui/input.tsx";

function TagEditor({ issue, refresh }: { issue: Issue; refresh: () => void }) {
  const [action, setAction] = useState<"add" | "rename" | "remove">("add");
  const [tag, setTag] = useState(""), [replacement, setReplacement] = useState("");
  const [error, setError] = useState(""), [pending, setPending] = useState(false);
  const tags = issue.finding.tags;
  const selectedTag = action === "add" ? tag : tags.includes(tag) ? tag : tags[0] ?? "";
  return <form className="stack" onSubmit={async e => {
    e.preventDefault(); setPending(true); setError("");
    try {
      await result(editTag({ repo: issue.repo, issue: issue.id, action, tag: selectedTag,
        ...(action === "rename" ? { replacement } : {}) }));
      setTag(""); setReplacement(""); refresh();
    } catch (e) { setError((e as Error).message); } finally { setPending(false); }
  }}>
    <h4>Edit tags</h4>
    <div className="wrap controls">
      <select aria-label="Tag action" value={action} onChange={e => { setAction(e.target.value as typeof action); setTag(""); }}>
        <option value="add">Add tag</option><option value="remove">Remove tag</option><option value="rename">Rename tag</option>
      </select>
      {action === "add" ? <Input aria-label="Tag name" required value={tag} onChange={e => setTag(e.target.value)} /> :
        <select aria-label="Existing tag" value={selectedTag} onChange={e => setTag(e.target.value)}>{tags.map(t => <option key={t}>{t}</option>)}</select>}
      {action === "rename" && <Input aria-label="New tag name" required value={replacement} onChange={e => setReplacement(e.target.value)}/>}
      <button className="button" disabled={pending || !selectedTag.trim() || (action === "rename" && !replacement.trim())}>Save tag</button>
    </div>{error && <p role="alert">{error}</p>}
  </form>;
}

function ReleaseDetails({ claim }: { claim: FindingClaim }) {
  const rows = (items: unknown): Record<string, unknown>[] => Array.isArray(items) ? items.filter(i => i && typeof i === "object") : [];
  const workspaces = rows(claim.workspaces), notes = rows(claim.releaseNotes);
  return <section className="stack"><h4>Upstream release</h4>
    <p>Latest: <code>{String(claim.latest ?? "unknown")}</code></p>
    {workspaces.map((w, i) => <div key={i} className="evidence stack">
      <p><code>{String(w.manifest)}</code> · declared <code>{String(w.declared)}</code> · installed resolution <code>{String(w.resolved ?? "unknown")}</code></p>
      {rows(w.applicability).map(a => <p key={String(a.version)}>Version {String(a.version)}: {a.withinDeclaredRange === null ?
        "range applicability unknown" : a.withinDeclaredRange ? "within the declared range" : "outside the declared range"}.</p>)}
    </div>)}
    {notes.map((n, i) => <section key={i} className="evidence stack"><h4>Publisher notes · {String(n.version)}</h4><p className="preserve-lines">{String(n.text)}</p>
      {typeof n.source === "string" && /^https?:\/\//i.test(n.source) && <a className="text-action" rel="noreferrer" target="_blank" href={n.source}>Publisher archive · {String(n.file)}</a>}</section>)}
    {!notes.length && <p>Version-specific publisher notes unavailable. API changes are unverified.</p>}
  </section>;
}

function IssueDetail({ issue, refresh, jump }: { issue: Issue; refresh: () => void; jump: number }) {
  const { finding, repo } = issue, test = finding.testEvidence;
  const citations = finding.evidence ?? [];
  return <div className="detail panel-inset section-stack">
    <CopyFinding key={JSON.stringify([issue.id, issue.lastRun, issue.status, issue.correctedAt, issue.resolutionEvidence])}
      repo={repo} issue={issue.id}/>
    <section className="stack"><h4>Evidence</h4><p className="field-hint">{issue.check} · last observed at <code>{issue.lastSeen}</code></p>
      <Evidence key={jump} repo={repo} citations={citations}
        initial={jump ? Math.max(0, citations.findIndex(c => c.path === finding.claim?.subject?.path)) : undefined}/>
      {!citations.length && <p>No local source citations in this report.</p>}
    </section>
    {issue.correctedAt && <section className="stack"><h4>Confirmed corrected at <code>{issue.correctedAt.slice(0, 9)}</code></h4>
      <Evidence repo={repo} citations={issue.resolutionEvidence}/></section>}
    {test && <section className="stack"><h4>Local regression test · {test.status}</h4>
      <p>Expected <code>{test.expected}</code>; observed <code>{test.actual ?? "unverified"}</code>.</p>
      <p className="field-hint">Base <code>{test.base}</code> · tip <code>{test.tip ?? "unavailable"}</code></p>
      <code>{test.branch}</code><pre>{test.command?.join(" ")}</pre>
      {test.setup && <p>Setup: {test.setup.command?.join(" ")} · {test.setup.status}</p>}
      <details><summary>Test output and diff</summary><pre>{test.output}</pre><pre>{test.diff}</pre></details>
    </section>}
    {finding.claim?.kind === "package-release" && <ReleaseDetails claim={finding.claim}/>}
    <details><summary>Recorded claim</summary>
      <pre>{JSON.stringify(finding.claim, null, 2)}</pre></details>
    <TagEditor issue={issue} refresh={refresh}/>
  </div>;
}

export function Findings({ issues, focus, refresh, children }: { issues: Issue[]; focus?: string; refresh: () => void; children?: ReactNode }) {
  const [search, setSearch] = useState(""), [tag, setTag] = useState(""), [status, setStatus] = useState("all");
  const [open, setOpen] = useState(focus);
  const [jump, setJump] = useState(0);
  const tags = [...new Set(issues.flatMap(i => i.finding.tags))].sort();
  const visible = issues.filter(i => (status === "all" || i.status === status || (status === "active" && i.status !== "corrected")) && (!tag || i.finding.tags.includes(tag)) &&
    [i.finding.summary, i.finding.claim?.subject?.path, i.finding.claim?.subject?.symbol, ...i.finding.tags].join(" ").toLowerCase().includes(search.toLowerCase()));
  return <section className="section-stack"><header className="stack"><h1>Findings</h1>
    <p className="muted">{issues.length} recorded {issues.length === 1 ? "issue" : "issues"} in this repository</p></header>
    {children}
    <div className="wrap controls"><label className="field">Search findings<Input type="search" value={search} onChange={e => setSearch(e.target.value)}/></label>
      <div className="field"><label htmlFor="finding-tag">Tag</label><select id="finding-tag" value={tag} onChange={e => setTag(e.target.value)}><option value="">All tags</option>{tags.map(t => <option key={t}>{t}</option>)}</select></div>
      <div className="field"><label htmlFor="finding-status">Status</label><select id="finding-status" value={status} onChange={e => setStatus(e.target.value)}>
        <option value="all">All statuses</option><option value="active">Open and needs recheck</option>
        {["open", "needs recheck", "corrected"].map(s => <option key={s}>{s}</option>)}</select></div></div>
    {visible.length ? <ul className="panel finding-list">{visible.map(i => <li key={i.id}>
      <FindingRow summary={i.finding.summary} source={[i.finding.claim?.subject?.path, i.finding.claim?.subject?.symbol].filter(Boolean).join(" · ") || "Location not recorded"}
        tags={i.finding.tags} status={i.status} open={open === i.id} onOpen={() => { setOpen(open === i.id ? undefined : i.id); setJump(0); }}
        onSource={i.finding.evidence?.length ? () => { setOpen(i.id); setJump(value => value + 1); } : undefined}/>
      {open === i.id && <IssueDetail issue={i} refresh={refresh} jump={jump}/>}
    </li>)}</ul> : <p className="panel panel-inset">{issues.length ? "No findings match these filters." : "No findings recorded. Check Settings to see which inspections have completed."}</p>}
  </section>;
}
