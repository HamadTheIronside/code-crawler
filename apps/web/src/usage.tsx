import { useState } from "react";
import { getUsage, type UsageActivity, type UsageMetric, type UsageReport } from "../../../packages/protocol/client.ts";
import { result, useRead } from "./data.ts";
import { Input } from "./ui/input.tsx";

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });
const quantity = (n: number, noun: string) => `${number.format(n)} ${noun}${n === 1 ? "" : "s"}`;
const seconds = (ms: number) => `${number.format(ms / 1000)} s`;
function measured(m: UsageMetric, total: number, unit: string, format = (n: number) => number.format(n)) {
  if (m.value === null) return "Not recorded";
  return format(m.value) + (m.observed < total ? ` (${m.observed} of ${quantity(total, unit)})` : "");
}
function Outcomes({ activity }: { activity: UsageActivity }) {
  return <>{activity.completed} completed · {activity.failed} failed · {activity.incomplete} incomplete</>;
}
function DataPoint({ label, value }: { label: string; value: string }) {
  return <div className="field"><dt className="field-hint">{label}</dt>
    <dd className="font-semibold tabular-nums">{value}</dd></div>;
}
function PiUsage({ data }: { data: UsageReport }) {
  const { pi, turns, requests, profiles, tokens } = data;
  const n = turns.value ?? 0;
  return <>
    <section className="panel panel-inset section-stack" aria-labelledby="usage-investigations">
      <header className="field"><h2 id="usage-investigations">Pi investigations</h2>
        <p>{quantity(data.investigations, "investigation")} · {quantity(pi.attempts, "saved attempt")}</p></header>
      {pi.attempts === 0 ? <p className="muted">No Pi attempts in this range.</p> : <>
        <dl className="usage-metrics">
          <DataPoint label="Assistant turns" value={measured(turns, pi.attempts, "attempt")}/>
          <DataPoint label="HTTP requests" value={measured(requests, pi.attempts, "attempt")}/>
          <DataPoint label="Total tokens" value={measured(tokens.total, n, "turn")}/>
          <DataPoint label="Elapsed time" value={measured(pi.elapsedMs, pi.attempts, "attempt", seconds)}/>
        </dl>
        <p className="field-hint"><Outcomes activity={pi}/>. Each revision and check version is one investigation.
          Retries are separate attempts. Turns count observed assistant responses; transport retries can make the request count different.</p>
      </>}
    </section>
    {pi.attempts > 0 && <section className="panel panel-inset section-stack" aria-labelledby="usage-tokens">
      <header className="field"><h2 id="usage-tokens">Token breakdown</h2>
        <p className="field-hint">Pi’s recorded usage across turns. Repeated context counts each time; output includes reasoning.</p></header>
      <dl className="usage-metrics">
        <DataPoint label="Uncached input" value={measured(tokens.input, n, "turn")}/>
        <DataPoint label="Output" value={measured(tokens.output, n, "turn")}/>
        <DataPoint label="Cache read" value={measured(tokens.cacheRead, n, "turn")}/>
        <DataPoint label="Cache write" value={measured(tokens.cacheWrite, n, "turn")}/>
      </dl>
      {data.providerCostUsd && <p>Provider-reported billed cost: {measured(data.providerCostUsd, n, "turn",
        v => `${v.toLocaleString(undefined, { maximumSignificantDigits: 12 })} USD`)}</p>}
      <div className="stack"><h3>Model and effort</h3>
        {!profiles.length && <p className="muted">No model responses recorded.</p>}
        {profiles.map(p => <div key={JSON.stringify([p.provider, p.model, p.responseModel, p.effort, p.requestedEffort])}
          className="usage-profile">
          <div className="field"><strong>{p.model ?? "Model not recorded"}</strong>
            <p className="field-hint">Runtime provider: {p.provider ?? "not recorded"} · Response model: {p.responseModel ?? "not recorded"}</p></div>
          <div className="field"><p>Effort: {p.effort ?? "not recorded"}</p>
            <p className="field-hint">Requested: {p.requestedEffort ?? "not recorded"}</p></div>
          <div className="field"><p>{quantity(p.turns, "turn")}</p>
            <p className="field-hint">Tokens: {measured(p.totalTokens, p.turns, "turn")}</p></div>
        </div>)}
      </div>
    </section>}
  </>;
}

function WorkerUsage({ data }: { data: UsageReport }) {
  const { worker, checks } = data;
  return <section className="panel panel-inset section-stack" aria-labelledby="usage-worker">
    <header className="field"><h2 id="usage-worker">Other worker checks</h2>
      <p>{quantity(worker.attempts, "saved attempt")} · <Outcomes activity={worker}/></p></header>
    {worker.attempts > 0 ? <>
      <p className="field-hint">These checks are separate from Pi usage. Elapsed time: {measured(worker.elapsedMs, worker.attempts, "attempt", seconds)}.</p>
      <table className="usage-table"><caption className="sr-only">Worker attempts by check</caption>
        <thead><tr><th scope="col">Check</th><th scope="col">Attempts</th><th scope="col">Outcome</th></tr></thead>
        <tbody>{checks.map(({ check, activity }) => <tr key={check}><th scope="row">{check}</th>
          <td>{number.format(activity.attempts)}</td><td>{activity.completed === activity.attempts ? "Completed" :
            <Outcomes activity={activity}/>}</td></tr>)}</tbody>
      </table>
    </> : <p className="muted">No other worker checks in this range.</p>}
  </section>;
}

export default function Usage({ repo, generation }: { repo: string; generation: number }) {
  const [range, setRange] = useState("all");
  const [custom, setCustom] = useState({ from: "", to: "" });
  const today = new Date();
  const utcDay = (date: Date) => date.toISOString().slice(0, 10);
  const from = range === "custom" ? custom.from : range === "all" ? "" :
    utcDay(new Date(today.getTime() - (Number(range) - 1) * 86_400_000));
  const to = range === "custom" ? custom.to : range === "all" ? "" : utcDay(today);
  const invalid = !!(from && to && from > to);
  const { data, error } = useRead(JSON.stringify([repo, from, to]), generation, signal =>
    invalid ? Promise.resolve(undefined) : result(getUsage({ repo, from: from || undefined, to: to || undefined }, { signal })));
  const total = data ? data.pi.attempts + data.worker.attempts : 0;
  return <section className="section-stack"><header className="stack"><h1>Usage</h1>
    <p className="muted">Review recorded attempts, elapsed time and model usage for this repository.</p></header>
    <div className="wrap controls"><label className="field">Time range
      <select value={range} onChange={e => setRange(e.target.value)}>
        <option value="all">All time</option><option value="1">Today (UTC)</option><option value="7">Last 7 days</option>
        <option value="30">Last 30 days</option><option value="custom">Custom dates</option>
      </select></label>
      {range === "custom" && <>
        <label className="field">From (UTC)<Input type="date" value={from} max={to || undefined} aria-invalid={invalid}
          aria-describedby={invalid ? "usage-date-error" : undefined} onChange={e => setCustom({ ...custom, from: e.target.value })}/></label>
        <label className="field">Through (UTC)<Input type="date" value={to} min={from || undefined} aria-invalid={invalid}
          aria-describedby={invalid ? "usage-date-error" : undefined} onChange={e => setCustom({ ...custom, to: e.target.value })}/></label>
      </>}
    </div>
    {invalid ? <p role="alert" id="usage-date-error">The start date must be on or before the end date.</p> :
      error ? <p role="alert">Cannot read usage: {error}</p> : !data ? <p role="status">Reading usage…</p> : <>
        <div className="field"><p role="status">{quantity(total, "saved attempt")} {from || to ? "in this date range" : "across all time"}</p>
          {data.undated > 0 && <p className="field-hint">{quantity(data.undated, "attempt")} without a recorded date
            {from || to ? " excluded. Choose All time to include undated work." : " included."}</p>}
          {data.datedBySubmission > 0 && <p className="field-hint">Date from the saved Pi submission for {quantity(data.datedBySubmission, "attempt")}.</p>}
        </div>
        {total ? <><PiUsage data={data}/><WorkerUsage data={data}/></> :
          <p className="panel panel-inset muted">No saved attempts {from || to ? "match these dates." : "for this repository yet."}</p>}
      </>}
  </section>;
}
