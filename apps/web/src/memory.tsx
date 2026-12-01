import { useMemo, useState } from "react";
import { Controls, MarkerType, ReactFlow } from "@xyflow/react";
import "@xyflow/react/style.css";
import { getMemory, type Issue } from "../../../packages/protocol/client.ts";
import { result, useRead } from "./data.ts";
import { Evidence } from "./evidence.tsx";

export default function Memory({ repo, generation, issues, openIssue }: {
  repo: string; generation: number; issues: Issue[]; openIssue: (id: string) => void;
}) {
  const { data: map, error } = useRead(repo, generation, signal => result(getMemory({ repo }, { signal })));
  const [selected, select] = useState("");
  const feature = map?.nodes.find(n => n.id === selected) ?? map?.nodes[0];
  const nodes = useMemo(() => (map?.nodes ?? []).map((n, i) => {
    const columns = Math.max(1, Math.ceil(Math.sqrt(map!.nodes.length)));
    return { id: n.id, data: { label: n.symbol }, ariaLabel: `${n.symbol} in ${n.path}`, selected: n.id === feature?.id,
      position: { x: (i % columns) * 210, y: Math.floor(i / columns) * 105 } };
  }), [map, feature?.id]);
  const edges = useMemo(() => (map?.edges ?? []).map((e, i) => ({
    id: `${e.from}:${e.to}:${i}`, source: e.from, target: e.to, markerEnd: { type: MarkerType.ArrowClosed } })), [map]);
  const related = issues.filter(i => i.finding.claim.subject.path === feature?.path && i.finding.claim.subject.symbol === feature?.symbol);
  return <section className="section-stack"><header className="stack"><h1>Memory</h1>
    <p className="muted">{map ? `${nodes.length} features · ${edges.length} observed calls · ${map.status}` : "Committed features and their relationships"}</p></header>
    {error && <p role="alert">{error}</p>}
    {!map && !error && <p role="status">Reading map…</p>}
    {map && !feature && <p className="panel panel-inset">No indexed functions at this revision.</p>}
    {map && feature && <>
      <div className="field"><label htmlFor="memory-feature">Feature</label><select id="memory-feature" value={feature.id} onChange={e => select(e.target.value)}>
        {map.nodes.map(n => <option key={n.id} value={n.id}>{n.symbol} · {n.path}</option>)}</select></div>
      <div className="graph panel" aria-label="Observed call graph">
        <ReactFlow key={map.revision} nodes={nodes} edges={edges} fitView nodesDraggable={false} nodesConnectable={false}
          onNodeClick={(_, node) => select(node.id)}><Controls showInteractive={false}/></ReactFlow>
      </div>
      <section className="panel panel-inset section-stack"><header className="stack"><h2>{feature.symbol}</h2><code>{feature.path}</code></header>
        <div className="stack"><h3>Observed calls</h3>
          {map.edges.filter(e => e.from === feature.id || e.to === feature.id).map((edge, i) => {
            const outgoing = edge.from === feature.id, target = outgoing ? edge.to : edge.from;
            return <div key={i} className="stack"><button className="text-action" onClick={() => select(target)}>
              {outgoing ? "Calls" : "Called by"} {target}</button><Evidence repo={repo} citations={[edge.evidence]}/></div>;
          })}
          {!map.edges.some(e => e.from === feature.id || e.to === feature.id) && <p>No call edges recorded for this feature.</p>}
        </div>
        <div className="stack"><h3>Explanation and evidence</h3>
          {map.explanations.filter(e => e.feature === feature.id).map(e => <div key={e.basis} className="stack">
            <p className="field-hint">{e.basis === "pi" ? "Pi interpretation" : "Source summary"} · {e.status}</p>
            <p className="preserve-lines">{e.text}</p><Evidence repo={repo} citations={e.evidence}/></div>)}
        </div>
        <div className="stack"><h3>Related findings</h3>{related.length ? related.map(i =>
          <button key={i.id} className="text-action" onClick={() => openIssue(i.id)}>{i.finding.summary}</button>) : <p>No findings linked to this symbol.</p>}</div>
      </section>
    </>}
    {map && <details className="panel panel-inset"><summary>Coverage gaps ({map.gaps.length})</summary>
      <ul className="stack">{map.gaps.map((g, i) => <li key={i}><code>{g.path}</code> {g.detail}</li>)}</ul></details>}
  </section>;
}
