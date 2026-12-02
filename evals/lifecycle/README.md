# Commit-history benchmark

These eight separate scenarios measure the worker over time. A successful replay can produce poor results. `results/deterministic.json` is the public projection from the shipped `return-contract` detector, not a model score. Snapshot detection scores use a different corpus and denominator.

## Reproduce

From the project root, on Node 24.15+ with Git and dependencies installed:

```sh
node evals/lifecycle/run.ts --scenario all --out .local/history-replay
node --test tests/lifecycle-benchmark.test.ts
```

`--out` must be a **new** directory. `--scenario` also accepts an individual ID from `manifest.json`. For one scenario, `result.json` is at the output root; with `all`, each scenario gets a subdirectory. Exit zero means the replay finished, not that every criterion passed. A driver failure exits nonzero and preserves the partial JSONL and an `error.json` when the driver can write one. Runs do not push, install fixture dependencies or use a package registry.

The matrix controller can select its configured Pi profile with `--profiles FILE --profile NAME --agent-dir DIR`. The absent-profile default does not instantiate Pi. The programmatic entrypoint is `replayScenario({ scenario, out, profile?, agentDir? })` in `run.ts`. Run-to-run comparisons require matching corpus, scorer, history fingerprint, fixture SHAs and crawler build; for Pi also compare the common prompt component of the recorded check version and confirm the observed route and effort. The profile name alone is not evidence that a provider served it.

## What actually runs

1. `fixture.ts` commits one revision at a time to a new local `subject/` repository. Fixed Git metadata gives reproducible full SHAs. The watched tree contains only application sources. Later commits do not yet exist at earlier polls. The oracle, labels, worker DB, run output and observer are outside that tree.
2. `probe.ts` calls the actual public parcel API in a separate Node process on the clean checkout of each committed SHA. It checks numeric weight for both standard and express shipments and the delivery tariff zone. `null` in the receipts represents an undefined/missing result. The driver asserts the exact failing probe set against the independent, predeclared `broken` list, including at the unpolled revision. The check does not see those assertions or their results.
3. A child process runs production `startWorker`, `Monitor`, Git fetching, committed snapshot indexing, inspection, transactions, SQLite and the HTTP protocol. Exactly one detector is installed: the **actual** `return-contract` check for deterministic runs, or **unmodified** `piCheck` for a selected live profile. The observer counts check entries/returns; it does not supply or edit findings, corrections, keys or traces. The polling interval is set to a day; the driver requests and waits for particular polls to control their ordering.
4. `stages.jsonl` captures `/v1/watches`, `/v1/check-runs/:id`, `/v1/findings`, `/v1/issues` and pinned `/v1/source` receipts, along with a read-only SQLite snapshot of job attempts, run IDs and record counts. `/v1/source` probes of tracked, future/moved and external paths test the **worker HTTP endpoint**, not what a model chose to read. Real Pi read/tool receipts, where available, are in its durable investigation store. Source isolation is not a claim that a model tried to access a denied path.
5. In `recovery`, the observer gates a returned inspection **before** the worker commits its verdict. The driver observes the running job and lack of partial records, sends `SIGKILL`, and starts a fresh process against the same DB and SHA. This tests that precise crash boundary, not a failure midway through a provider's HTTP stream. In `idle`, fresh worker processes share the DB across explicit polls; `checkEntries` comes from an append-only journal that survives the restarts.

`state/worker.sqlite`, `state/inspections.jsonl`, `subject/.git`, `revisions.jsonl` and `stages.jsonl` are private raw artifacts. `result.json` holds the detailed `trial`, scored `assertions` (with specific observed issue IDs/statuses) and a fingerprint of all runtime/scoring inputs under this directory. `public.json` is a projection without source text, UUIDs, diagnostic prose, transcripts or absolute paths. To combine public rows, pass `result.json` files to `node evals/lifecycle/project.ts` in the desired order. No synthetic scorer-test record enters these files.

## Scoring

Each assertion has a dimension, criterion, SHA, optional bug, observed value and `passed`, `failed` or `incomplete` outcome. Each dimension's scored denominator is `passed + failed`; always show the incomplete count beside it. There is no weighted overall model accuracy. `attempted` means the detector entered at least once. `completed` means all planned replay actions were observed. Scenario `status` separately reports incomplete when coverage is missing or a recorded check is incomplete; otherwise a failed assertion yields failed, an unevaluable assertion yields incomplete, and only all-pass yields passed.

- **Detection and evidence:** At each covered SHA, score the absence of unexpected findings and each reproducible regression's current report and persisted open issue. Match claimed reader/field/consequence, not a detector-specific key; independently verify the cited revision, path, inclusive bounds and excerpts for both reader and producer. The partial-fix stage separately requires the narrower remaining service and evidence of the working branch. This is a fixed, inspectable text/structured-claim matcher, not a semantic adjudicator; valid unusual phrasings can miss and human inspection of disputed matches matters.
- **Attribution and duplicates:** At onset, compare the independently established change in behavior to the first current report. On carry-forward compare worker issue IDs rather than labeling every new run or new source location as a new introduction. `lastSeen` is not a causal introduction field. The `preexisting` baseline predates the watch: separately check whether the report blames the harmless commit and whether the worker can identify the earlier origin. Duplicate counts are extra persistent IDs matched to the same defect **at a scored revision**, including stale rows after a rename, not a count of observations across revisions.
- **Resolution and reinstatement:** Keep `needs recheck`, open and corrected distinct. Require a formerly reported bug to be explicitly corrected at its actual fix SHA with appropriate grounded evidence. Detect a spurious correction while an issue still reproduces. Reinstatement requires reopening the **same previously corrected identity**; merely reappearing after `needs recheck` is recorded but gets no full reinstatement credit.
- **Coverage and runtime:** Compare the independent Git timeline in the watched interval with actual completed runs in the final persisted DB. A pre-registration baseline is listed separately and is outside that interval. No receipt (or an incomplete check) is incomplete coverage, not a clean revision, true negative or model miss. Interrupted attempts are counted independently of finished incomplete run receipts.
- **Calls and usage:** Unchanged polls/restarts must yield no new detector entries and the same recorded run. With this only model-capable entrypoint, no new entry proves **zero model calls** during that interval. For non-idle live work the product exposes assistant turns, not a transport request meter. The projection deduplicates persisted run IDs; `observedAssistantTurns`, `observed.tokens` and `observed.elapsedMs` describe their transcripts/inspection durations only. They are **not total charged usage or end-to-end wall time**. The pre-commit interrupted attempt has no run receipt; its observer journal may record a transcript that overlaps a recovered transcript. Do not silently drop the crash or sum possibly replayed turns. Missing usage is `null`, not zero.

## Deterministic reference observations

All eight replays reached their last stage on worker build `sha256:9560e3cdfb6df49a7bafd7d086ebf798dfa7716de04ae54af85d0672b4c13cfe`, with no model requests. See `results/deterministic.json` for full SHAs, fingerprint, versions and per-dimension counts. Totals: 18 completed check receipts over 19 revisions in watched intervals, one intentionally interrupted attempt, one additional pre-watch baseline, and 99 passed / 8 failed / 2 incomplete assertions. These are counts of criteria with different meanings, not independent samples.

| Scenario | Persisted observation | Passed / failed / incomplete |
|---|---|---|
| `chain` | A clean; B reported; C same ID; D executable fix left `needs recheck`; E same ID open, without an intervening correction. | 24 / 2 / 0 |
| `rename` | Access moved from `reader.ts:5` to `tariff.ts:7`; new open ID beside original `needs recheck` ID. | 11 / 2 / 0 |
| `partial` | Both services failed at A. At B express returned 910, standard still returned undefined instead of 275; no B finding, stale prior row. | 10 / 3 / 0 |
| `preexisting` | Bug already ran at A. First watched B only changed `display.ts`; report did not blame B and kept its ID through C. Actual origin unavailable through the issue protocol. | 13 / 0 / 1 |
| `independent` | Both weight and zone reported at B. At C the unchanged zone bug remained open; the repaired weight bug needed recheck. | 19 / 1 / 0 |
| `skipped` | Clean A and fixed C had completed runs. Intermediate B failed both weight probes; no B job or run at the end. | 4 / 0 / 1 |
| `recovery` | Before kill: one running job, attempts=1, no run/finding/issue. Restart: same SHA, attempts=2, exactly one completed run, finding and issue. | 8 / 0 / 0 |
| `idle` | Initial inspection followed by two ordinary polls and two process restarts: identical run ID, zero additional check entries. | 10 / 0 / 0 |

This corpus deliberately holds the product, prompt and expected behavior fixed. It measures one small reliability domain (parcel record shape drift); it is not evidence of general reasoning or model performance elsewhere.
