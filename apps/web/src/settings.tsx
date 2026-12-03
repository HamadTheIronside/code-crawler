import { useState } from "react";
import { getCheckRun, getScanChanges, getSettings, getStatus, updateSettings, type Settings as Intervals,
  type ListWatches200Item as Watch } from "../../../packages/protocol/client.ts";
import { SettingsField } from "./components.tsx";
import { result, useRead } from "./data.ts";
import { SkillSettings } from "./skill-settings.tsx";

const when = (ms: number | null) => ms === null ? "Not checked" : ms === 0 ? "Due now" : new Date(ms).toLocaleString();
function Run({ id }: { id: string }) {
  const { data, error } = useRead(id, 0, signal => result(getCheckRun(id, { signal })));
  return error ? <p role="alert">{error}</p> : data ? <div className="stack">
    <p><strong>{data.check}</strong> · <code>{data.checkVersion}</code> · {data.status}</p>
    <p>{data.examined.length} examined entries at <code>{data.revision.slice(0, 9)}</code></p>
    {data.skill && <div className="stack"><p><code>{data.skill.skill}</code> · {data.examined.length} of {data.eligibleFiles ?? "unknown"} scoped files read</p>
      <p>{data.skill.task}</p><p>Include: <code>{data.skill.include.join(", ")}</code>
        {!!data.skill.exclude?.length && <> · Exclude: <code>{data.skill.exclude.join(", ")}</code></>}</p>
      <p>Skill digest: <code>{data.skill.digest}</code>{data.skill.pin && <> · Git pin: <code>{data.skill.pin}</code></>}</p>
      <p>{data.skill.model ?? "No model selected"}{data.skill.effort && <> · {data.skill.effort}</>}</p></div>}
    {data.diagnostics.map((d, i) => <p key={i}>{d}</p>)}
    <details><summary>Examined sources</summary><ul>{data.examined.map((e, i) => <li key={i}><code>{e.path}</code> · {e.detail}</li>)}</ul></details>
  </div> : <p>Reading run…</p>;
}

interface SettingsProps { watch?: Watch; generation:number; refresh:()=>void }
export function SettingsView({ watch, generation, refresh, openChecks }: SettingsProps & {openChecks:()=>void}) {
  const { data, error } = useRead("intervals", generation, signal => result(getSettings({ signal })));
  const worker = useRead("status", generation, signal => result(getStatus({ signal })));
  const [draft, setDraft] = useState<Partial<Record<keyof Intervals, string>>>({});
  const [feedback, setFeedback] = useState(""), [pending, setPending] = useState(false);
  const invalid = (s?: string) => s !== undefined && (!/^\d+$/.test(s) || !Number.isSafeInteger(Number(s)) || Number(s) < 1);
  const field = (name: keyof Intervals, label: string, help: string) => <SettingsField label={label} help={help} type="number" min={1}
    value={draft[name] ?? String(data?.[name] ?? "")} onChange={e => { setDraft({ ...draft, [name]: e.target.value }); setFeedback(""); }}
    error={invalid(draft[name]) ? "Enter a positive whole number of seconds." : undefined}/>;
  return <section className="section-stack"><header className="stack"><h1>Settings</h1>
    <p className="muted">Set the polling cadence for every repository on this worker.</p></header>
    <form className="panel panel-inset section-stack" onSubmit={async e => {
      e.preventDefault(); setPending(true); setFeedback("");
      const patch = Object.fromEntries(Object.entries(draft).map(([k,v]) => [k, Number(v)]));
      try { await result(updateSettings(patch)); setDraft({}); setFeedback("Polling intervals saved."); refresh(); }
      catch (e) { setFeedback((e as Error).message); } finally { setPending(false); }
    }}><h2>Polling intervals</h2>{error && <p role="alert">{error}</p>}
      <fieldset disabled={pending || !data} className="stack">
        {field("gitPollSeconds", "Git polling interval (seconds)", "Time between checks of the advertised default branch.")}
        {field("releasePollSeconds", "Release polling interval (seconds)", "Time between checks for direct dependency releases.")}
      </fieldset>
      <div className="wrap"><button className="button" disabled={!data || !Object.keys(draft).length || Object.values(draft).some(invalid) || pending}>Save intervals</button>
        <span role="status">{feedback}</span></div></form>
    <section className="panel panel-inset stack"><h2>Worker and repository</h2>
      <p>Pi model: <strong>{worker.error ?? (worker.data ? worker.data.piModel ?? "Not configured" : "Reading…")}</strong></p>
      {watch && <><p>Watched branch: <code>{watch.branch ?? "Waiting for Git"}</code></p>
        <p>Git: {when(watch.lastGit)} · next {when(watch.nextGit)}</p>
        <p>Releases: {when(watch.lastRelease)} · next {when(watch.nextRelease)}</p>
        {watch.diagnostic && <p>{watch.diagnostic}</p>}{watch.releaseDiagnostic && <p>{watch.releaseDiagnostic}</p>}</>}
    </section>
    <button className="text-action" onClick={openChecks}>Manage skill checks</button>
  </section>;
}
export function Checks({watch,generation,refresh}:SettingsProps) {
  const [run,setRun] = useState("");
  return <section className="section-stack"><header className="stack"><h1>Checks</h1>
    <p className="muted">Inspect the current checks or configure a skill for this watch.</p></header>
    {watch && <section className="panel panel-inset stack"><h2>Current checks</h2>
      {[...watch.current.map(c => ({ label: c.checkId, status: c.status, id: c.lastRun, version: c.version })),
        ...watch.packages.map(p => ({ label: p.name, status: p.status, id: p.run, version: "package release" }))].map(c =>
        <div className="stack" key={`${c.version}:${c.label}`}><button className="text-action" disabled={!c.id} aria-expanded={run === c.id}
          onClick={() => setRun(run === c.id ? "" : c.id!)}>{c.label} · {c.status}</button>
          {run === c.id && c.id && <><code>{c.version}</code><Run id={c.id}/></>}</div>)}
      {!watch.current.length && !watch.packages.length && <p>Waiting for the first inspection.</p>}
    </section>}
    <SkillSettings repo={watch?.repo} generation={generation} refresh={refresh}/>
  </section>;
}

export function Receipts({watch,generation}:{watch:Watch;generation:number}) {
  const {data,error} = useRead(`${watch.repo}:${watch.head}`,generation,signal=>result(getScanChanges({repo:watch.repo},{signal})));
  const [expanded,setExpanded] = useState("");
  // The protocol exposes compared, current and package runs. It does not expose
  // a complete attempt ledger; show exactly which receipts this index covers.
  const records = new Map<string,{name:string;revision:string|null;status:string}>();
  for (const c of data?.checks??[]) for (const receipt of [c.current,c.previous]) {
    if (receipt?.run) records.set(receipt.run,{name:c.check,revision:receipt.revision,status:receipt.status});
  }
  for (const c of watch.current) if (c.lastRun && !records.has(c.lastRun))
    records.set(c.lastRun,{name:c.checkId,revision:null,status:c.status});
  for (const p of watch.packages) records.set(p.run,{name:p.name,revision:null,status:p.status});
  return <section className="section-stack"><header className="stack"><h1>Run receipts</h1>
    <p className="muted">Saved runs from the latest comparison and the current checks on this watch.</p></header>
    {error && <p role="alert">Could not read the scan comparison: {error}</p>}
    {!data && !error && <p role="status">Reading receipts…</p>}
    {!records.size && data && <p>No run receipts are available for this watch yet.</p>}
    <ul className="receipt-list">{Array.from(records,([id,r])=><li key={id}><button aria-expanded={expanded===id}
      onClick={()=>setExpanded(expanded===id?"":id)}><strong>{r.name}</strong><code>{(r.revision??id).slice(0,9)}</code><span>{r.status}</span></button>
      {expanded===id && <div className="receipt-detail"><Run id={id}/></div>}</li>)}</ul>
  </section>;
}
