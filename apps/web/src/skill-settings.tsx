import { useId, useState } from "react";
import { disableSkillCheck, enableSkillCheck, installSkill, listInstalledSkills, listSkillChecks, validateSkillCheck,
  type InstalledSkill, type SkillActivation, type SkillInstall } from "../../../packages/protocol/client.ts";
import { SettingsField } from "./components.tsx";
import { result, useRead } from "./data.ts";

const emptyInstall: SkillInstall = { id: "", source: "", entry: "SKILL.md", ref: "HEAD" };

function Catalog({ skills, refresh }: { skills: InstalledSkill[]; refresh: () => void }) {
  const [form, set] = useState(emptyInstall);
  const [busy, setBusy] = useState(false), [feedback, say] = useState("");
  function edit(skill: InstalledSkill, ref: string) {
    set({ id: skill.id, source: skill.source, entry: skill.entry, ref, previousPin: skill.pin }); say("");
  }
  const field = (key: keyof typeof emptyInstall, label: string, help: string) =>
    <SettingsField label={label} help={help} value={form[key] ?? ""} onChange={e => set({ ...form, [key]: e.target.value })}/>;
  return <details className="stack"><summary>Install or update a Git skill</summary>
    <p className="field-hint">Installation saves a pinned copy on this worker. Choose where to run it separately.</p>
    <ul className="stack">{skills.map(s => <li key={s.id}><strong>{s.id}</strong> · <code>{s.pin.slice(0, 9)}</code>
      {" "}<button className="text-action" disabled={busy} onClick={() => edit(s, "HEAD")}>Update {s.id}</button>
      {s.versions.filter(pin => pin !== s.pin).map(pin => <button key={pin} className="text-action" disabled={busy}
        onClick={() => edit(s, pin)}>Restore {pin.slice(0, 9)}</button>)}</li>)}</ul>
    <form className="stack" onSubmit={async e => {
      e.preventDefault(); setBusy(true); say("");
      try { const s = await result(installSkill(form)); set(emptyInstall); say(`${s.id} installed at ${s.pin.slice(0, 9)}.`); refresh(); }
      catch (error) { say((error as Error).message); } finally { setBusy(false); }
    }}><fieldset className="stack" disabled={busy}>
      {field("id", "Installed skill ID", "Use this name when enabling the skill.")}
      {field("source", "Git source", "A Git URL or local repository path on the worker.")}
      {field("entry", "Skill entry", "Path to SKILL.md from the root of that repository.")}
      {field("ref", "Git ref or commit", "A branch, tag or exact commit. Updates are explicit.")}
      {form.previousPin && <p>Replacing <code>{form.previousPin.slice(0, 9)}</code>. Enabled checks will use the selected pin.</p>}
      <div className="wrap"><button className="button" disabled={!form.id || !form.source || !form.entry || !form.ref}>
        {form.previousPin ? "Apply selected pin" : "Install skill"}</button>
        {form.previousPin && <button type="button" className="text-action" onClick={() => set(emptyInstall)}>Cancel update</button>}</div>
    </fieldset><p role="status">{feedback}</p></form></details>;
}

function Activations({ repo, generation, refresh }: { repo: string; generation: number; refresh: () => void }) {
  const pathsId = useId();
  const records = useRead(repo, generation, signal => result(listSkillChecks({ repo }, { signal })));
  const [id, setId] = useState(""), [skill, setSkill] = useState(""), [task, setTask] = useState("");
  const [include, setInclude] = useState("README.md"), [exclude, setExclude] = useState("");
  const [busy, setBusy] = useState(false), [feedback, say] = useState("");
  const globs = (value: string) => value.split("\n").map(v => v.trim()).filter(Boolean);
  const config: SkillActivation = { skill, task, include: globs(include), exclude: globs(exclude) };
  async function act(work: () => Promise<string>) {
    setBusy(true); say("");
    try { say(await work()); refresh(); } catch (e) { say((e as Error).message); } finally { setBusy(false); }
  }
  return <div className="stack"><h3>Enabled on this watch</h3>
    {records.error && <p role="alert">{records.error}</p>}
    {records.data && !Object.keys(records.data).length && <p className="field-hint">No skills enabled here through Settings or the CLI.</p>}
    {Object.entries(records.data ?? {}).map(([key, c]) => <div className="wrap" key={key}>
      <strong>{key}</strong><code>{c.skill}</code><button className="text-action" disabled={busy} onClick={() => {
        setId(key); setSkill(c.skill); setTask(c.task); setInclude(c.include.join("\n")); setExclude((c.exclude ?? []).join("\n")); say("");
      }}>Edit {key}</button><button className="text-action" disabled={busy} onClick={() => void act(async () => {
        await result(disableSkillCheck(repo, key)); return `${key} disabled. Saved findings remain available.`;
      })}>Disable {key}</button></div>)}
    <form className="stack" onSubmit={e => {
      e.preventDefault(); void act(async () => { await result(enableSkillCheck(repo, id, config)); return `${id} enabled on this watch.`; });
    }}><fieldset className="stack" disabled={busy}>
      <SettingsField label="Check ID" help="Identifies findings and run history for this task." value={id} onChange={e => setId(e.target.value)}/>
      <SettingsField label="Skill" help="Use installed:name or ./path/to/SKILL.md in the watched repository." value={skill} onChange={e => setSkill(e.target.value)}/>
      <SettingsField label="Review task" help="What should the skill look for in these files?" value={task} onChange={e => setTask(e.target.value)}/>
      <div className="field"><label htmlFor={pathsId + "-include"}>Include paths (one glob per line)</label>
        <textarea id={pathsId + "-include"} value={include} onChange={e => setInclude(e.target.value)}/></div>
      <div className="field"><label htmlFor={pathsId + "-exclude"}>Exclude paths (optional, one glob per line)</label>
        <textarea id={pathsId + "-exclude"} value={exclude} onChange={e => setExclude(e.target.value)}/></div>
      <div className="wrap"><button type="button" className="text-action" disabled={!id || !skill || !config.include.length || !task}
        onClick={() => void act(async () => {
          const v = await result(validateSkillCheck(repo, id, config));
          return `${v.eligibleFiles} matching files at ${v.revision.slice(0, 9)}. No model was run.`;
        })}>Preview scope</button><button className="button" disabled={!id || !skill || !config.include.length || !task}>
        {records.data && Object.hasOwn(records.data, id) ? "Save check" : "Enable check"}</button></div>
    </fieldset></form><p role="status">{feedback}</p></div>;
}

export function SkillSettings({ repo, generation, refresh }: { repo?: string; generation: number; refresh: () => void }) {
  const catalog = useRead("skill-catalog", generation, signal => result(listInstalledSkills({ signal })));
  return <section className="panel panel-inset stack"><h2>Skill checks</h2>
    {catalog.error && <p role="alert">{catalog.error}</p>}
    <Catalog skills={catalog.data ?? []} refresh={refresh}/>
    {repo ? <details className="stack"><summary>Manage checks for this watch</summary>
      <Activations key={repo} repo={repo} generation={generation} refresh={refresh}/></details> : <p>Select a watch to enable a check.</p>}
  </section>;
}
