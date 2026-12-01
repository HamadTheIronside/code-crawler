import { useState } from "react";
import { createRoot } from "react-dom/client";
import { FindingRow, SettingsField } from "./components.tsx";
import "./theme.css";

function Specimen() {
  const [value, setValue] = useState("300");
  return <main className="page">
    <header className="stack">
      <h1 className="text-3xl font-semibold tracking-tight">Finding and field specimens</h1>
      <p className="text-muted-foreground">Code Crawler component proof · fixture data</p>
    </header>
    <section className="stack" aria-labelledby="finding-title">
      <h2 id="finding-title" className="font-semibold">Finding row</h2>
      <div className="panel"><FindingRow
        summary="The checkout fee still promises a percentage of the subtotal after billing switched to a flat charge"
        source="pricing.ts · fee() · 82a5483"
        tags={["stale comment", "checkout", "contract evidence", "billing policy"]} /></div>
    </section>
    <section className="stack" aria-labelledby="field-title">
      <h2 id="field-title" className="font-semibold">Settings field</h2>
      <div className="panel panel-inset"><SettingsField label="Git polling interval (seconds)"
        help="Time between checks for a new default-branch revision." type="number" min={1}
        value={value} onChange={event => setValue(event.target.value)}
        error={Number.isSafeInteger(Number(value)) && Number(value) > 0 ? undefined : "Enter a whole number of seconds greater than zero."} /></div>
    </section>
  </main>;
}

createRoot(document.getElementById("root")!).render(<Specimen />);
