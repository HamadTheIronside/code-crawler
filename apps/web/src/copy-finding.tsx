import { useEffect, useRef, useState } from "react";
import { getFindingMarkdown } from "../../../packages/protocol/client.ts";
import { result, useRead } from "./data.ts";

export function CopyFinding({ repo, issue }: { repo: string; issue: string }) {
  const [attempt, retry] = useState(0);
  // Load on detail expansion: the actual clipboard write starts during the
  // user's gesture, even in browsers that discard activation across a fetch.
  const { data: markdown, error } = useRead(issue, attempt, signal => result(getFindingMarkdown({ repo, issue }, { signal })));
  const [outcome, setOutcome] = useState<"idle" | "copying" | "copied" | "manual">("idle");
  const field = useRef<HTMLTextAreaElement>(null);
  function selectText() {
    const el = field.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(0, el.value.length, "backward");
    el.scrollTop = 0;
  }
  useEffect(() => { if (outcome === "manual") selectText(); }, [outcome]);
  async function copy() {
    if (!markdown) return;
    if (navigator.clipboard?.writeText) {
      setOutcome("copying");
      try { await navigator.clipboard.writeText(markdown); setOutcome("copied"); return; }
      catch { /* Permission denied: offer the same text for manual copying. */ }
    }
    setOutcome("manual");
    selectText();
  }
  return <section className="stack" aria-label="Share finding">
    <button className="button secondary" onClick={copy} disabled={!markdown || outcome === "copying"}>Copy Markdown</button>
    <p className="field-hint" role="status">{outcome === "copied" ? "Markdown copied." : outcome === "manual" ?
      "Clipboard unavailable. Copy the selected text below." : "Includes the claim, revision and saved evidence."}</p>
    {outcome === "manual" && <label className="field">Finding Markdown
      <textarea ref={field} readOnly rows={8} value={markdown}/></label>}
    {error && <><p role="alert">Could not load finding Markdown: {error}</p>
      <button className="text-action" onClick={() => retry(n => n + 1)}>Retry loading Markdown</button></>}
  </section>;
}
