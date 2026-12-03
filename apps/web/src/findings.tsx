import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ArrowLeft, ChevronRight, Circle, CircleCheck, CircleDashed, ListFilter, Search, Tag } from "lucide-react";
import { editTag, type FindingClaim, type Issue } from "../../../packages/protocol/client.ts";
import { useLocation, visit } from "./navigation.ts";
import { CopyFinding } from "./copy-finding.tsx";
import { Evidence } from "./evidence.tsx";
import { result } from "./data.ts";
import { Input } from "./ui/input.tsx";

function TagEditor({ issue, refresh }: { issue: Issue; refresh: () => void }) {
  const [action, setAction] = useState<"add" | "rename" | "remove">("add");
  const [tag, setTag] = useState(""), [replacement, setReplacement] = useState("");
  const [error, setError] = useState(""), [pending, setPending] = useState(false);
  const tags = issue.finding.tags ?? [];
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
      {action === "add" ? <Input aria-label="Tag name" autoFocus required value={tag} onChange={e => setTag(e.target.value)} /> :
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

function IssueDetail({ issue, jump }: { issue: Issue; jump: number }) {
  const { finding, repo } = issue, test = finding.testEvidence;
  const citations = finding.evidence ?? [];
  return <div className="detail section-stack">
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
    {finding.claim && <details><summary>Recorded claim</summary>
      <pre>{JSON.stringify(finding.claim, null, 2)}</pre></details>}
  </div>;
}

const statusNames: Record<string,string> = {open:"Open", "needs recheck":"Needs recheck", corrected:"Corrected", active:"Open and needs recheck", all:"All statuses"};
function StatusMark({status}: {status:string}) {
  const Icon = status === "corrected" ? CircleCheck : status === "needs recheck" ? CircleDashed : Circle;
  return <Icon className="status-mark" aria-hidden="true"/>;
}
function Tags({tags}: {tags:string[]}) {
  return <ul className="finding-tags" aria-label="Tags">{tags.map(tag=><li key={tag}><span/>{tag}</li>)}</ul>;
}
function IssueProperties({issue,refresh}:{issue:Issue;refresh:()=>void}) {
  const [editing,setEditing] = useState(false);
  return <><div className="reader-properties">
    <span><StatusMark status={issue.status}/>{statusNames[issue.status]??issue.status}</span>
    <Tags tags={issue.finding.tags??[]}/><button className="text-action" aria-expanded={editing}
      onClick={()=>setEditing(!editing)}>{editing ? "Close tag editor" : "Edit tags"}</button>
  </div>{editing && <div className="tag-editor"><TagEditor issue={issue} refresh={refresh}/></div>}</>;
}
export function Findings({ issues, repo, refresh }: { issues: Issue[]; repo:string; refresh: () => void }) {
  const params = useLocation(), id = params.get("issue"), search = params.get("q") ?? "", tag = params.get("tag") ?? "";
  const rawStatus = params.get("status"), status = rawStatus && Object.hasOwn(statusNames,rawStatus) ? rawStatus : "open";
  const selected = issues.find(i=>i.id===id);
  const heading = useRef<HTMLHeadingElement>(null), list = useRef<HTMLUListElement>(null), last = useRef<string|null>(null);
  const tags = [...new Set(issues.flatMap(i => i.finding.tags ?? []))].sort();
  const visible = issues.filter(i => {
    const labels = i.finding.tags ?? [], subject = i.finding.claim?.subject;
    return (status === "all" || i.status === status || (status === "active" && i.status !== "corrected")) &&
      (!tag || labels.includes(tag)) && [i.finding.summary, subject?.path, subject?.symbol, i.check, ...labels]
        .join(" ").toLowerCase().includes(search.trim().toLowerCase());
  });
  const filter = (key:string,value:string) => visit({[key]:value}, {keep:true, replace:true});
  const select = (issue:string, source=false) => visit({repo,issue,source:source?"1":undefined}, {keep:true,fromList:true});
  function close() {
    if (history.state?.fromFindingList) history.back();
    else visit({issue:undefined,source:undefined}, {keep:true,replace:true});
  }
  useLayoutEffect(()=>{
    if (id) heading.current?.focus();
    else if (last.current) list.current?.querySelector<HTMLButtonElement>(`[data-finding="${CSS.escape(last.current)}"] .row-title`)?.focus();
    last.current=id;
  },[id]);
  function rowKey(e: KeyboardEvent<HTMLButtonElement>, index:number) {
    const delta = e.key==="ArrowDown"?1:e.key==="ArrowUp"?-1:0;
    if (!delta || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    list.current?.querySelectorAll<HTMLButtonElement>(".row-title")[index+delta]?.focus();
  }
  if (id) return <section className="issue-reader" onKeyDown={e=>{
    if (e.key==="Escape" && !e.defaultPrevented && !document.querySelector('[role="dialog"]')) {
      e.preventDefault(); close();
    }
  }}>
    <header className="reader-bar"><button onClick={close}><ArrowLeft/>Back to findings</button><h1 className="sr-only">Findings</h1></header>
    {!selected ? <h2 tabIndex={-1} ref={heading}>Finding unavailable in this repository</h2> :
      <article key={selected.id} className="reader-body"><IssueProperties issue={selected} refresh={refresh}/>
        <h2 ref={heading} tabIndex={-1}>{selected.finding.summary}</h2>
        <IssueDetail issue={selected} jump={params.get("source")==="1"?1:0}/>
      </article>}
  </section>;
  return <section className="worklist">
    <header className="list-heading"><ListFilter/><h1>Findings</h1></header>
    <div role="search" aria-label="Filter findings" className="filter-bar">
      <label className="filter-chip"><StatusMark status={status}/><span>Status</span><select aria-label="Status" value={status} onChange={e=>filter("status",e.target.value)}>
        {Object.entries(statusNames).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
      <label className="filter-chip"><Tag/><select aria-label="Tag" value={tag} onChange={e=>filter("tag",e.target.value)}>
        <option value="">All tags</option>{tag&&!tags.includes(tag)&&<option>{tag}</option>}{tags.map(t=><option key={t}>{t}</option>)}</select></label>
      <label className="claim-search"><Search/><input aria-label="Search findings" type="search" placeholder="Search findings…" value={search} onChange={e=>filter("q",e.target.value)}/></label>
    </div>
    <div className="list-strip"><StatusMark status={status}/><strong>{statusNames[status]==="All statuses"?"All findings":statusNames[status]}</strong>
      <span aria-live="polite">{visible.length}<span className="sr-only"> findings</span></span></div>
    {visible.length ? <ul className="finding-list" ref={list}>{visible.map((i,index)=>{
      const {finding} = i, subject = finding.claim?.subject;
      const location = [subject?.path,subject?.symbol].filter(Boolean).join(" · ") || "Location not recorded";
      return <li key={i.id} data-finding={i.id}><div className="finding-index" title={`${i.status} · ${i.id}`}>
        <StatusMark status={i.status}/><span className="sr-only">{i.status}</span><code>{i.id.slice(0,7)}</code></div>
        <div className="claim-cell"><button className="row-title" onKeyDown={e=>rowKey(e,index)} onClick={()=>select(i.id)}>{finding.summary}</button>
          {finding.evidence?.length ? <button className="row-source" aria-label={`Open source evidence for ${location}`} onClick={()=>select(i.id,true)}>{location}</button>
          : <code className="row-source">{location}</code>}</div>
        <Tags tags={finding.tags??[]}/><ChevronRight className="row-chevron" aria-hidden="true"/>
      </li>;
    })}</ul> : <div className="list-empty"><p>{issues.length ? "No findings match these filters." : "No findings recorded. Open Checks to see which inspections have completed."}</p>
      {!!issues.length && <button className="text-action" onClick={()=>visit({repo, view:"findings",status:"all"},{replace:true})}>Show all saved findings</button>}</div>}
  </section>;
}
