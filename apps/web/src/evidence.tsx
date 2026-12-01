import { useState } from "react";
import { getSource, type Citation } from "../../../packages/protocol/client.ts";
import { result, useRead } from "./data.ts";

function Source({ repo, citation }: { repo: string; citation: Citation }) {
  const { path, revision } = citation;
  const { data, error } = useRead(JSON.stringify([repo, revision, path]), 0,
    signal => result(getSource({ repo, revision, path }, { signal })));
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Reading committed file…</p>;
  return <pre aria-label={`Source of ${path}`}>{data.text.split("\n").map((line, i) =>
    <span key={i} className={i + 1 >= citation.start && i + 1 <= citation.end ? "source-mark" : undefined}>{i + 1}: {line}{"\n"}</span>)}</pre>;
}

export function Evidence({ repo, citations }: { repo: string; citations: Citation[] }) {
  const [shown, show] = useState<string>();
  return <div className="stack">{citations.map((c, i) => {
    const key = JSON.stringify([c.revision, c.path, c.role, c.start, c.end, i]);
    return <section className="evidence stack" key={key}>
      <p><strong>{c.role}</strong>{" · "}<code>{c.path}:{c.start}{c.end !== c.start && `–${c.end}`}</code></p>
      <pre>{c.excerpt}</pre>
      <button className="text-action" aria-expanded={shown === key} onClick={() => show(shown === key ? undefined : key)}>
        {shown === key ? "Close source" : "Read source"} at {c.revision.slice(0, 9)}</button>
      {shown === key && <Source repo={repo} citation={c}/>}
    </section>;
  })}</div>;
}
