import { lazy, Suspense, useState } from "react";
import { createRoot } from "react-dom/client";
import { listIssues, listWatches, watchRepository, type ListWatches200Item as Watch } from "../../../packages/protocol/client.ts";
import { result, useChanges, useRead } from "./data.ts";
import { Findings } from "./findings.tsx";
import { ScanChanges } from "./scan-changes.tsx";
import { SettingsView } from "./settings.tsx";
import { Input } from "./ui/input.tsx";
import "./theme.css";

const Memory = lazy(() => import("./memory.tsx"));
const Usage = lazy(() => import("./usage.tsx"));
const views = ["Findings", "Memory", "Usage", "Settings"] as const;
type View = typeof views[number];
function AddRepo({ onAdded }: { onAdded: (id: string) => void }) {
  const [source, setSource] = useState(""), [error, setError] = useState(""), [pending, setPending] = useState(false);
  return <form className="panel panel-inset stack" onSubmit={async e => {
    e.preventDefault(); setPending(true); setError("");
    try { const r = await result(watchRepository({ source: source.trim() })); onAdded(r.id); }
    catch (e) { setError((e as Error).message); } finally { setPending(false); }
  }}><h2>Watch a repository</h2><label className="field">Git URL or absolute local path
      <Input value={source} onChange={e => setSource(e.target.value)} required autoComplete="off" /></label>
    <p className="field-hint">The worker inspects the default branch. Add repositories whose code and tests you trust.</p>
    <button className="button" disabled={pending || !source.trim()}>Watch repository</button>{error && <p role="alert">{error}</p>}</form>;
}
function RepoView({ watch, view, generation, refresh, focus, openIssue }: { watch: Watch; view: View; generation: number;
  refresh: () => void; focus?: string; openIssue: (id: string) => void }) {
  const { data, error } = useRead(watch.repo, generation, signal => result(listIssues({ repo: watch.repo }, { signal })));
  if (view === "Settings") return <SettingsView watch={watch} generation={generation} refresh={refresh}/>;
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Reading repository…</p>;
  return view === "Findings" ? <Findings issues={data} refresh={refresh} focus={focus}>
    <ScanChanges repo={watch.repo} head={watch.head} generation={generation}/></Findings> :
    <Suspense fallback={<p role="status">Loading Memory…</p>}><Memory repo={watch.repo} generation={generation} issues={data} openIssue={openIssue}/></Suspense>;
}
function App() {
  const { generation, refresh } = useChanges();
  const { data: watches, error } = useRead("watches", generation, signal => result(listWatches({ signal })));
  const [selection, select] = useState(new URL(location.href).searchParams.get("repo") ?? "");
  const [view, setView] = useState<View>(() => views.find(v => v.toLowerCase() === new URL(location.href).searchParams.get("view")) ?? "Findings");
  const [adding, add] = useState(false), [focus, setFocus] = useState<string>();
  const watch = watches?.find(w => w.repo === selection) ?? (selection ? undefined : watches?.[0]);
  function choose(id: string) {
    const url = new URL(location.href); url.searchParams.set("repo", id); history.replaceState(null, "", url);
    select(id); setFocus(undefined); add(false);
  }
  function navigate(v: View) {
    const url = new URL(location.href);
    if (v === "Findings") url.searchParams.delete("view"); else url.searchParams.set("view", v.toLowerCase());
    history.replaceState(null, "", url); setView(v);
  }
  return <main className="workspace"><header className="masthead">
    <div className="brand"><svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32" fill="none">
      <path d="M6 8h10v16h10M16 16h10" stroke="currentColor" strokeWidth="2.5"/><path d="M3 5h6v6H3zm20 8h6v6h-6zm0 8h6v6h-6z" fill="currentColor"/>
    </svg><strong>Code Crawler</strong></div>
    <div className="wrap controls">{!!watches?.length && <div className="field"><label htmlFor="watched-repository">Repository</label>
      <select id="watched-repository" value={watch?.repo ?? ""} onChange={e => choose(e.target.value)}>
      {!watch && <option value="">Choose a repository</option>}
      {watches.map(w => <option key={w.repo} value={w.repo}>{w.source}</option>)}</select></div>}
      {!!watches?.length && <button className="button secondary" onClick={() => add(!adding)} aria-expanded={adding}>{adding ? "Close" : "Add repository"}</button>}</div>
  </header>
    <nav className="nav" aria-label="Repository views">{views.map(v =>
      <button key={v} aria-current={view === v ? "page" : undefined} onClick={() => { navigate(v); setFocus(undefined); }}>{v}</button>)}</nav>
    {error && <p role="alert">Cannot read the worker: {error}</p>}
    {(adding || (watches && !watches.length)) && <AddRepo onAdded={id => { choose(id); refresh(); }}/>}
    {view === "Usage" && watch ? <Suspense fallback={<p role="status">Loading Usage…</p>}>
      <Usage repo={watch.repo} generation={generation}/></Suspense> :
      watch ? <RepoView key={watch.repo} watch={watch} view={view} generation={generation} refresh={refresh} focus={focus}
      openIssue={id => { setFocus(id); navigate("Findings"); }}/> : view === "Settings" ?
      <SettingsView generation={generation} refresh={refresh}/> : !watches && !error ? <p role="status">Connecting to the worker…</p> :
      selection && !adding ? <p>Waiting for the selected repository. Choose another repository above if needed.</p> :
      view === "Usage" && watches && !watches.length ? <section className="stack"><h1>Usage</h1>
        <p>Watch a repository to see its recorded usage here.</p></section> : null}
  </main>;
}
createRoot(document.getElementById("root")!).render(<App/>);
