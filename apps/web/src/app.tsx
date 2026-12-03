import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { listIssues, listWatches, watchRepository, type ListWatches200Item as Watch } from "../../../packages/protocol/client.ts";
import { result, useChanges, useRead } from "./data.ts";
import { Findings } from "./findings.tsx";
import { ScanChanges } from "./scan-changes.tsx";
import { Checks, Receipts, SettingsView } from "./settings.tsx";
import { repositoryName, screens, useLocation, visit, type Screen } from "./navigation.ts";
import { WorkspaceShell } from "./workspace-shell.tsx";
import { SidebarProvider } from "./ui/sidebar.tsx";
import { Input } from "./ui/input.tsx";
import "./theme.css";

const Memory = lazy(() => import("./memory.tsx"));
const Usage = lazy(() => import("./usage.tsx"));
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
function RepoView({ watch, view, generation, refresh }: { watch: Watch; view: "findings" | "memory"; generation: number; refresh: () => void }) {
  const { data, error } = useRead(watch.repo, generation, signal => result(listIssues({ repo: watch.repo }, { signal })));
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <section className="section-stack"><h1>{screens[view]}</h1><p role="status">Reading repository…</p></section>;
  return view === "findings" ? <Findings issues={data} repo={watch.repo} refresh={refresh}/> :
    <Memory repo={watch.repo} generation={generation} issues={data}
      openIssue={issue=>visit({repo:watch.repo,view:"findings",issue})}/>;
}
function App() {
  const { generation, refresh } = useChanges();
  const { data: watches, error } = useRead("watches", generation, signal => result(listWatches({ signal })));
  const params = useLocation(), selection = params.get("repo"), requested = params.get("view")?.toLowerCase();
  const view: Screen = requested && Object.hasOwn(screens,requested) ? requested as Screen : "findings";
  const watch = watches?.find(w => w.repo === selection) ?? (selection ? undefined : watches?.[0]);
  const scope = watch?.repo ?? selection ?? undefined;
  const navigate = (next: Screen) => visit({repo:scope,view:next});
  const choose = (repo: string) => visit({repo,view});
  useEffect(() => {
    if (!selection && watch) visit({repo:watch.repo}, {keep:true, replace:true});
  }, [selection,watch?.repo]);
  const route = `${scope}:${view}`, prior = useRef<string|null>(null);
  useEffect(() => {
    document.title = `${screens[view]}${watch ? ` · ${repositoryName(watch.source)}` : ""} · Code Crawler`;
    if (!watches) return;
    if (prior.current !== null && route!==prior.current) {
      document.getElementById("workspace-content")?.focus({preventScroll:true});
      window.scrollTo(0,0);
    }
    prior.current=route;
  }, [route,view,watch?.source,watches]);
  const add = <AddRepo onAdded={repo=>{visit({repo,view:"findings"});refresh();}}/>;
  function content() {
    if (error) return <p role="alert">Cannot read the worker: {error}</p>;
    if (!watches) return <p role="status">Connecting to the worker…</p>;
    if (view === "repositories") return <section className="section-stack"><h1>Repositories</h1>
      <ul className="repo-list">{watches.map(w=><li key={w.repo}><button onClick={()=>visit({repo:w.repo,view:"findings"})}>
        <strong>{repositoryName(w.source)}</strong><span>{w.source}</span></button></li>)}</ul>{add}</section>;
    if (view === "settings") return <SettingsView key={scope} watch={watch} generation={generation} refresh={refresh} openChecks={()=>navigate("checks")}/>;
    if (view === "checks") return <Checks key={scope} watch={watch} generation={generation} refresh={refresh}/>;
    if (!watch) return <section className="section-stack"><h1>{screens[view]}</h1>{selection?
      <p>This repository is not in the current watch list. Choose another repository to continue.</p>:
      <><p>Watch a repository to see its {view === "usage" ? "recorded usage" : "saved work"} here.</p>{add}</>}</section>;
    if (view === "usage") return <Usage key={watch.repo} repo={watch.repo} generation={generation}/>;
    if (view === "receipts") return <Receipts key={watch.repo} watch={watch} generation={generation}/>;
    if (view === "changes") return <section className="section-stack"><h1>Scan changes</h1><ScanChanges key={watch.repo} repo={watch.repo} head={watch.head} generation={generation}/></section>;
    return <RepoView key={watch.repo} watch={watch} view={view} generation={generation} refresh={refresh}/>;
  }
  return <SidebarProvider><WorkspaceShell screen={view} {...{watches,watch,choose,navigate}}>
    <Suspense fallback={<p role="status">Loading {screens[view]}…</p>}>{content()}</Suspense>
  </WorkspaceShell></SidebarProvider>;
}
createRoot(document.getElementById("root")!).render(<App/>);
