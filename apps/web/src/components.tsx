import { useId, type InputHTMLAttributes } from "react";
import { Badge } from "./ui/badge.tsx";
import { Input } from "./ui/input.tsx";

export function FindingRow({ summary, source, tags, open, onOpen, onSource, status }: { summary: string; source: string; tags: string[];
  open?: boolean; onOpen?: () => void; onSource?: () => void; status?: string }) {
  return <article className="panel-inset stack">
    <h3 className="text-lg leading-snug font-semibold wrap-anywhere">{onOpen ?
      <button className="row-title" aria-expanded={open} onClick={onOpen}>{summary}</button> : summary}</h3>
    <code className="text-sm wrap-anywhere text-muted-foreground">{onSource ?
      <button className="text-action" aria-label={`Open source evidence for ${source}`} onClick={onSource}>{source}</button> : source}</code>
    <ul className="wrap" aria-label="Tags">{tags.map(tag => <li key={tag} className="max-w-full"><Badge>{tag}</Badge></li>)}</ul>
    {status && <span className="field-hint">Status: {status}</span>}
  </article>;
}

interface FieldProps extends Pick<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "min" | "type"> {
  label: string;
  help: string;
  error?: string;
}
export function SettingsField({ label, help, error, ...input }: FieldProps) {
  const id = useId();
  return <div className="field">
    <label htmlFor={id} className="font-medium">{label}</label>
    <Input {...input} id={id} aria-describedby={`${id}-help${error ? ` ${id}-error` : ""}`} aria-invalid={!!error} />
    <p id={`${id}-help`} className="field-hint">{help}</p>
    {error && <p role="alert" id={`${id}-error`} className="text-sm font-medium text-destructive">{error}</p>}
  </div>;
}
