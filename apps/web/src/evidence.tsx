import { lazy, Suspense, useState } from "react";
import type { Citation } from "../../../packages/protocol/client.ts";

const SourceViewer = lazy(() => import("./source-viewer.tsx"));

function citationKey(c: Citation, i: number) {
  return JSON.stringify([c.revision, c.path, c.role, c.start, c.end, i]);
}

export function Evidence({ repo, citations, initial }: { repo: string; citations: Citation[]; initial?: number }) {
  const [shown, show] = useState(initial !== undefined && citations[initial] ? citationKey(citations[initial], initial) : undefined);
  return <div className="stack">{citations.map((c, i) => {
    const key = citationKey(c, i);
    const hasRange = Number.isSafeInteger(c.start) && c.start > 0 && Number.isSafeInteger(c.end) && c.end >= c.start;
    const readable = hasRange && c.path && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(c.revision);
    return <section className="evidence stack" key={key}>
      <p><strong>{c.role}</strong>{" · "}<code>{c.path}{hasRange && `:${c.start}${c.end !== c.start ? `–${c.end}` : ""}`}</code></p>
      <pre>{c.excerpt}</pre>
      {readable ? <button className="text-action" aria-expanded={shown === key} onClick={() => show(shown === key ? undefined : key)}>
        {shown === key ? "Close source" : "Read source"} at {c.revision.slice(0, 9)}</button> :
        <p className="field-hint">Full source location not recorded.</p>}
      {readable && shown === key && <Suspense fallback={<p role="status">Opening source…</p>}><SourceViewer repo={repo} citation={c} focus={initial === i}/></Suspense>}
    </section>;
  })}</div>;
}
