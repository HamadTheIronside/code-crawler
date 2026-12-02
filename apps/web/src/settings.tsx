import { useState } from "react";
import { getCheckRun, getSettings, getStatus, updateSettings, type Settings as Intervals,
  type ListWatches200Item as Watch } from "../../../packages/protocol/client.ts";
import { SettingsField } from "./components.tsx";
import { result, useRead } from "./data.ts";
import { SkillSettings } from "./skill-settings.tsx";

const when = (ms: number | null) => ms === null ? "Not checked" : ms === 0 ? "Due now" : new Date(ms).toLocaleString();
function Run({ id }: { id: string }) {
  const { data, error } = useRead(id, 0, signal => result(getCheckRun(id, { signal })));
  return error ? <p role="alert">{error}</p> : data ? <div className="stack">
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

export function SettingsView({ watch, generation, refresh }: { watch?: Watch; generation: number; refresh: () => void }) {
  const { data, error } = useRead("intervals", generation, signal => result(getSettings({ signal })));
  const worker = useRead("status", generation, signal => result(getStatus({ signal })));
  const [draft, setDraft] = useState<Partial<Record<keyof Intervals, string>>>({});
  const [feedback, setFeedback] = useState(""), [pending, setPending] = useState(false), [run, setRun] = useState("");
  const invalid = (s?: string) => s !== undefined && (!/^\d+$/.test(s) || !Number.isSafeInteger(Number(s)) || Number(s) < 1);
  const field = (name: keyof Intervals, label: string, help: string) => <SettingsField label={label} help={help} type="number" min={1}
    value={draft[name] ?? String(data?.[name] ?? "")} onChange={e => { setDraft({ ...draft, [name]: e.target.value }); setFeedback(""); }}
    error={invalid(draft[name]) ? "Enter a positive whole number of seconds." : undefined}/>;
  return <section className="section-stack"><header className="stack"><h1>Settings</h1>
    <p className="muted">Worker settings apply across watched repositories.</p></header>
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
    <SkillSettings repo={watch?.repo} generation={generation} refresh={refresh}/>
    {watch && <section className="panel panel-inset stack"><h2>Checks</h2>
      {[...watch.current.map(c => ({ label: c.checkId, status: c.status, id: c.lastRun, version: c.version })),
        ...watch.packages.map(p => ({ label: p.name, status: p.status, id: p.run, version: "package release" }))].map(c =>
        <div className="stack" key={`${c.version}:${c.label}`}><button className="text-action" disabled={!c.id} aria-expanded={run === c.id}
          onClick={() => setRun(run === c.id ? "" : c.id!)}>{c.label} · {c.status}</button>
          {run === c.id && c.id && <><code>{c.version}</code><Run id={c.id}/></>}</div>)}
      {!watch.current.length && <p>Waiting for the first inspection.</p>}
    </section>}
  </section>;
}
