import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getSource, getSourceDiff, type Citation, type DiffFile, type SourceDiff } from "../../../packages/protocol/client.ts";
import { result, useRead } from "./data.ts";
import { language, type Token } from "./source-languages.ts";
import { Input } from "./ui/input.tsx";

type Props = { repo: string; citation: Citation };
type FileText = Pick<DiffFile, "text" | "path">;
type Line = { old?: number; at?: number; sign?: string; text: string; tokens?: Token[] };
type Tokens = (Token[][] | null)[];
const previewBytes = 1024 * 1024;
const pageSize = 64;

function lines(text?: string) {
  if (!text) return [];
  const result = text.split("\n");
  if (result.at(-1) === "") result.pop();
  return result.map(line => line.endsWith("\r") ? line.slice(0, -1) : line);
}

// Keep plain text available immediately. Tokenize complete files (including multiline
// grammar state) off the main thread; never send repository contents off this origin.
function useSyntax(files: (FileText | undefined)[]) {
  const [record, set] = useState<{ files: typeof files; tokens: Tokens }>();
  useEffect(() => {
    const inputs = files.map(file => {
      const lang = file && language(file.path), text = file?.text;
      return lang && text && text.length <= 128 * 1024 ? { lang, text } : null;
    });
    if (!inputs.some(Boolean)) return;
    let worker: Worker;
    try { worker = new Worker(new URL("./source-syntax.worker.ts", import.meta.url), { type: "module" }); }
    catch { return; }
    worker.onmessage = ({ data }: MessageEvent<Tokens | null>) => {
      if (data) set({ files, tokens: data });
      worker.terminate();
    };
    worker.onerror = () => worker.terminate();
    worker.postMessage(inputs);
    return () => worker.terminate();
  }, [files]);
  return record?.files === files ? record.tokens : undefined;
}

function Window({ count, anchor, row, label, diff, citation }: { count: number; anchor: number; row: (index: number) => Line;
  label: string; diff?: boolean; citation?: Citation }) {
  const home = Math.max(0, Math.min(count - pageSize, anchor - 3));
  const [first, setFirst] = useState(home);
  const last = Math.min(count, first + pageSize);
  const [lineNumber, setLineNumber] = useState("");
  const pane = useRef<HTMLDivElement>(null);
  function scrollToEvidence() {
    const el = pane.current, target = el?.querySelector("[data-cited]");
    if (el && target) {
      const box = target.getBoundingClientRect();
      el.scrollTop += box.top - el.getBoundingClientRect().top - 2 * box.height;
    }
  }
  useLayoutEffect(() => {
    if (first === home) scrollToEvidence();
    else pane.current?.scrollTo(0, 0);
  }, [first, home]);
  function move(to: number) {
    setFirst(to);
    if (to === first && to === home) scrollToEvidence();
  }
  return <div className="stack">
    {count > pageSize && <div className="wrap source-pages">
      <button className="text-action" disabled={!first} onClick={() => move(Math.max(0, first - pageSize))}>Previous lines</button>
      <span className="field-hint">{first + 1}–{last} of {count}</span>
      <button className="text-action" disabled={last === count} onClick={() => move(last)}>Next lines</button>
      {citation && anchor >= 0 && <button className="text-action" onClick={() => move(home)}>Jump to evidence</button>}
      {!diff && <form className="wrap source-jump" onSubmit={e => {
        e.preventDefault(); move(Number(lineNumber) - 1); pane.current?.scrollTo(0, 0); pane.current?.focus();
      }}>
        <Input aria-label="Go to source line" type="number" placeholder="Line" min={1} max={count} required
          value={lineNumber} onChange={e => setLineNumber(e.target.value)}/>
        <button className="text-action">Go</button>
      </form>}
    </div>}
    <div className="code-sheet" role="region" aria-label={label} tabIndex={0} ref={pane}>
      {diff && <div className="code-row diff-row code-key" aria-hidden="true"><span>Old</span><span>New</span></div>}
      {Array.from({ length: last - first }, (_, n) => {
        const line = row(first + n);
        const cited = citation && line.at !== undefined && line.at >= citation.start && line.at <= citation.end;
        const kind = line.sign === "+" ? "added" : line.sign === "-" ? "removed" : undefined;
        return <div className={`code-row${diff ? " diff-row" : ""}`} data-long={line.text.length > 4096 || undefined}
          data-cited={cited || undefined} data-change={kind} key={first + n}>
          {diff && <span className="gutter">{line.old && <span className="sr-only">Old line </span>}{line.old}</span>}
          <span className="gutter">{line.at && <span className="sr-only">{diff ? "New line " : "Line "}</span>}{line.at}</span>
          {diff && <span className="change-sign" aria-label={kind}>{line.sign}</span>}
          <code>{cited && <span className="sr-only">Cited line: </span>}
            {line.tokens ? line.tokens.map((token, i) => <span key={i}
              style={{ color:`light-dark(${token.light ?? "inherit"}, ${token.dark ?? "inherit"})` }}>{token.content}</span>) : line.text}
          </code>
        </div>;
      })}
    </div>
  </div>;
}

function FileView({ file, citation }: { file: FileText; citation: Citation }) {
  const files = useMemo(() => [file], [file]);
  const tokens = useSyntax(files)?.[0];
  const text = useMemo(() => lines(file.text), [file]);
  if (!text.length) return <p>This file is empty.</p>;
  return <div className="stack"><p className="field-hint">{text.length} {text.length === 1 ? "line" : "lines"} · {
    tokens ? language(file.path) : "Plain text"} · {citation.start > text.length ? "Cited range is outside this file" : `Evidence at ${range(citation)}`}</p>
    <Window count={text.length} anchor={citation.start - 1} citation={citation} label={`Source of ${file.path}`}
      row={i => ({ at: i + 1, text: text[i], tokens: tokens?.[i] })}/>
  </div>;
}

function Source({ repo, citation }: Props) {
  const { path, revision } = citation;
  const [full, setFull] = useState(false);
  const { data: response, error } = useRead(JSON.stringify([repo, revision, path, full]), 0,
    signal => getSource({ repo, revision, path, maxBytes: full ? Number.MAX_SAFE_INTEGER : previewBytes }, { signal }));
  if (error) return <p role="alert">{error}</p>;
  if (!response) return <p role="status">Reading committed file…</p>;
  if (response.status !== 200) return <div className="stack"><p role="status">{response.data.error}</p>
    {Number(response.status) === 413 && !full && <button className="text-action" onClick={() => setFull(true)}>Load full file as plain text</button>}</div>;
  return <FileView file={response.data} citation={citation}/>;
}

function range(c: Citation) { return c.start === c.end ? `L${c.start}` : `L${c.start}–${c.end}`; }

const statusNames: Record<SourceDiff["status"], string> = {
  added: "Added file", deleted: "Deleted file", modified: "Modified file", renamed: "Renamed file",
  unchanged: "No change", "no-parent": "No parent commit", "base-unavailable": "Parent unavailable",
};

function Hunks({ data, citation }: { data: SourceDiff; citation: Citation }) {
  const files = useMemo(() => [data.before, data.after], [data]);
  const tokens = useSyntax(files);
  const oldLines = useMemo(() => lines(data.before?.text), [data]);
  const newLines = useMemo(() => lines(data.after?.text), [data]);
  const cited = data.after?.path === citation.path ? citation : undefined;
  const ranges = useMemo(() => data.hunks.map(h => {
    const newCount = h.operations.replaceAll("-", "").length;
    return { start: h.newStart, end: h.newStart + newCount - 1 };
  }), [data]);
  const relevant = ranges.findIndex(r => cited && r.start <= cited.end && r.end >= cited.start);
  const [index, select] = useState(Math.max(0, relevant));
  const hunk = data.hunks[index];
  // Two line cursors: a removal only advances the parent, an addition only the recorded file.
  const { previous, current, anchor } = useMemo(() => {
    const previous = new Uint32Array(hunk.operations.length), current = new Uint32Array(hunk.operations.length);
    let old = hunk.oldStart, at = hunk.newStart, anchor = -1;
    for (let i = 0; i < hunk.operations.length; i++) {
      const sign = hunk.operations[i];
      if (sign !== "+") previous[i] = old++;
      if (sign !== "-") {
        if (cited && at >= cited.start && at <= cited.end && anchor < 0) anchor = i;
        current[i] = at++;
      }
    }
    return { previous, current, anchor };
  }, [hunk, cited]);
  function row(i: number): Line {
    const old = previous[i], at = current[i];
    return { sign: hunk.operations[i], old: old || undefined, at: at || undefined,
      text: at ? newLines[at - 1] : oldLines[old - 1],
      tokens: at ? tokens?.[1]?.[at - 1] : tokens?.[0]?.[old - 1] };
  }
  return <div className="stack">
    {data.hunks.length > 1 && <label className="field">Change hunk<select value={index} onChange={e => select(Number(e.target.value))}>
      {data.hunks.map((h, i) => <option key={i} value={i}>{i + 1} of {data.hunks.length} · −{h.oldStart} +{h.newStart}</option>)}</select></label>}
    {cited && relevant < 0 && <p className="field-hint">The cited lines are outside the changed hunks.</p>}
    <Window key={index} count={hunk.operations.length} anchor={anchor} diff citation={cited} row={row} label={`Changes to ${data.path}`}/>
    {[data.before, data.after].map((file, i) => file?.text && !file.text.endsWith("\n") ?
      <p className="field-hint" key={i}>{i === 0 ? "Parent" : "Recorded"} file has no newline at end of file.</p> : null)}
  </div>;
}

function Changes({ repo, citation }: Props) {
  const { path, revision } = citation;
  const { data, error } = useRead(JSON.stringify([repo, revision, path]), 0,
    signal => result(getSourceDiff({ repo, revision, path }, { signal })));
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Comparing Git snapshots…</p>;
  return <div className="stack"><h5 className="font-semibold">{statusNames[data.status]}</h5>
    {data.baseRevision && <p className="field-hint">First parent <code>{data.baseRevision}</code></p>}
    {data.status === "renamed" && <p><code>{data.before?.path}</code> → <code>{data.after?.path}</code></p>}
    {data.before && data.after && data.before.mode !== data.after.mode &&
      <p className="field-hint">Mode <code>{data.before.mode}</code> → <code>{data.after.mode}</code></p>}
    {data.detail && <p>{data.detail}</p>}
    {!!data.hunks.length && <Hunks data={data} citation={citation}/>}
  </div>;
}

export default function SourceViewer(props: Props & { focus?: boolean }) {
  const [view, setView] = useState<"Source" | "Changes">("Source");
  const region = useRef<HTMLElement>(null);
  useEffect(() => { if (props.focus) region.current?.focus(); }, [props.focus]);
  return <section className="source-view panel panel-inset stack" aria-label="Committed evidence" ref={region} tabIndex={-1}>
    <header className="stack"><h5><code>{props.citation.path}</code> · {range(props.citation)}</h5>
      <p className="field-hint">Recorded commit <code>{props.citation.revision}</code></p></header>
    <div className="nav" role="group" aria-label="Evidence view">{(["Source", "Changes"] as const).map(v =>
      <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{v}</button>)}</div>
    {view === "Source" ? <Source {...props}/> : <Changes {...props}/>}
  </section>;
}
