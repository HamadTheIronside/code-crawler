# Replaying the live Pi benchmark

The two experiments use the frozen crawler, stock `pi-review` check, its
unchanged instructions, and the same Pi Codex OAuth account. The investigator
can list and read committed files, inspect the pinned relationship graph,
and submit a structured review. It cannot run commands/tests, inspect Git
history, browse files outside the subject, or see the scoring labels. These
are measurements of that investigator as shipped.

## Active versus historical selections

The operator replaced Sol 6.1 with **Sol 6.2** on December 2, 2026.
Existing Sol 6.1 receipts retain their original identity and usage; they
are superseded history and excluded from active comparisons. No new Sol
6.1 request, probe, retry, or fallback belongs in this benchmark.

`capabilities.json` is the allow-listed output of `probe.mjs`. Each accepted
row required a successful short, non-benchmark response via Pi's
`openai-codex-responses` API, with the approved request model and captured
outbound `reasoning.effort`. Local selection rejection is distinguished from
provider rejection or failure. No response-side model ID was echoed in
these probes. A probe does not establish finding quality.

Astra 6.2 and Sol 6.1 each accepted `low`, `medium`, `high`, `xhigh`, and
`max`. Terra 6.1 additionally accepted Pi `off`, sent as `none`. Terra
6.2 was unavailable to this stock Pi runtime. `minimal` actually sent `low`
on all three models; it is recorded as an alias, not a separately measured
minimal effort. `ultra` was not selectable in stock Pi 1.7. No implicit
default or unapproved substitute is in the matrix.

Sol 6.2 was independently probed through the same account. See
`sol-6.2/capabilities.json`: exact `low`, `medium`, `high`, `xhigh`, `max`
were accepted; `minimal` sent `low`, and `off`/`ultra` were not selectable.
Its snapshot and history plans use separate private state. The public
`sol-6.2/equivalence.json` receipt compares the complete case list and SHA,
labels, oracles, crawler, worker tools, prompt, scorer and history fixture
with the respective original plans before combining approved rows.

## Replay and export

Use the **snapshot** `build.revision` in `results.json` and the separate
**history** revision in `lifecycle.json` for their respective commands.
The history run was frozen at `d679c139cce7c149ba00aad3b0f2bfe780e2abf9`.
Use an ordinary clean checkout or detached worktree at the respective SHA,
with `npm ci` and the Node and Git versions in `build.tools`. Set
`PI_CODING_AGENT_DIR` to the absolute path of the approved Pi OAuth
directory, not an API key. Keep the private state directory outside the
watched fixture, and out of version control.

```bash
unset OPENAI_API_KEY CODEX_API_KEY
# For new Sol work, run in the replacement checkout, never the older Sol cohort.
export STATE="$PWD/.local/benchmark-sol-6.2"
export CAP="$PWD/evals/benchmark/sol-6.2/capabilities.json"
node evals/benchmark/matrix.mjs freeze --state "$STATE" --capabilities "$CAP"
node evals/benchmark/matrix.mjs history-freeze --state "$STATE" --capabilities "$CAP"
node evals/benchmark/matrix.mjs run --state "$STATE" --jobs 2
node evals/benchmark/matrix.mjs run --scope history --state "$STATE" --jobs 1
node evals/benchmark/matrix.mjs export --state "$STATE" --capabilities "$CAP" --out "$STATE/results.public.json"
node evals/benchmark/matrix.mjs export --scope history --state "$STATE" --out "$STATE/history.public.json"
```

For an offline reproduction of the published snapshot projection from the
original private observations, use `evals/benchmark/capabilities.json`
instead of new probes for both `freeze` and `export`: the plan pins the
exact capability file digest. The exporter checks the pinned evaluator
checkout, case SHA, original label digest, stored score against a fresh
rescore, requested/observed selection and runtime tools. It emits only
identifiers, counts, timing, reported usage, categorical reasons and
digests; never the claim text, private source, oracle output, run
transcripts, credentials or account IDs.

```bash
# Run from the replacement checkout, passing immutable original worktrees.
# BASE_STATE is the absolute directory holding the original two pinned plans.
node evals/benchmark/resume-selected.mjs --checkout "$BASE_SNAPSHOT_CHECKOUT" --state "$BASE_STATE" --jobs 3
node evals/benchmark/resume-selected.mjs --checkout "$BASE_HISTORY_CHECKOUT" --state "$BASE_STATE" --scope history --jobs 2
# Frozen offline export of the full original plans, retaining all superseded cells.
node "$BASE_SNAPSHOT_CHECKOUT/evals/benchmark/matrix.mjs" export --state "$BASE_STATE" --out "$BASE_STATE/results.public.json"
node "$BASE_HISTORY_CHECKOUT/evals/benchmark/matrix.mjs" export --scope history --state "$BASE_STATE" --out "$BASE_STATE/history.public.json"
```

The defaults schedule every accepted distinct profile and every unit.
To replay a particular replacement cell in **new private state**, add `--profile
gpt-6.2-sol-high --case pagination`, or `--scope history --scenario chain
--profile gpt-6.2-sol-high`. Rerunning the selected coordinator against its original
state resumes missing cells instead of re-running successful ones. An
explicit `--retry-failed` can retry a repaired authentication or runner
failure; transient transport/rate failures back off. The first attempt
remains primary. A healthy unit has no benchmark deadline or token budget.
The product's existing stop condition for repeated tool rounds without
new-source progress remains part of what is being measured.

## Unit of observation

- **Snapshot:** one real worker watch, fresh object store, SQLite worker,
  Pi investigation and single-commit fixture for each model/effort/case
  attempt. Bug/control never share investigator state. The subject contains
  only that case's `snapshot/` files; the case ID, profile name, family,
  expected result, gold claims, prior findings, and oracle files are not
  in the investigator prompt. Legacy source snapshots include their original
  committed tests. The evaluator runs the contract independently after the
  worker returns, using the same probe for both sides of each new pair.
  The tagged public legacy subset is explicitly opted into the selected
  remote account. Model tools do not gain execution access.
- **History:** one fresh real watch/database per profile/scenario/attempt,
  retained through the chronological stages and recovery of that scenario.
  The source evolves one commit at a time; no later revision is preloaded
  into the model. The same deterministic poll, no-poll, restart, and
  interruption controls are replayed for every profile. Scores for
  lifecycle identity, attribution, evidence, coverage, resolution, recovery
  and idle work belong only in the history export.
- **Primary score:** the first attempt of each matched snapshot. Successful
  retries remain separate. Completed-only detection/strict support divide
  by labeled issues on eligible bug cases; a flagged control is a completed
  clean case with **any** persisted finding. Full planned counts, actual
  completion, automated confirmed outcomes, and pending cases are retained.
  `pendingIssues` counts distinct issues per case with pending finding
  candidates; a different, confirmed finding for that issue can already be
  in `automatedHits`. These counts are not a disjoint partition of issues.
  Null means not adjudicated or not observed, never a measured zero.
  The primary compared intersection uses identical completed case IDs across
  profiles. One observation per cell gives sample outcomes, not a variance
  estimate, ranking, or guarantee.
- **Time and tokens:** snapshot elapsed milliseconds are worker check
  `inspect` wall time, excluding queue/setup/oracle time. Tokens are the
  sum of provider-reported per-turn totals only if every turn has a meter.
  Medians use completed first attempts with known measurements and show
  their own `timed`/`metered` counts. They are not billed costs. History
  totals cover unique persisted worker runs; an interrupted pre-commit
  attempt may not appear in those totals. `idleModelCalls: 0` is inferred
  from unchanged check-entry counters and run identity across explicit idle
  actions, not from assumptions about idle time.
  At first the run used four snapshot slots and two separate history
  slots on the same host and subscription. The original Sol-high baseline
  ran first. After cutover, the Astra/Terra allowlist used three snapshot
  and two history slots; the separate Sol 6.2 cohort used two snapshot
  slots and one history slot.
  A fresh Pi investigation does not control provider-side caching,
  subscription load, or other tenants. Treat latency as observed under
  these conditions, not as isolated model throughput.
- **Adjudication:** opaque candidate references and the original automatic
  verdict are retained. The separate [blind review rule](review.md) governs
  independent adjudication and cannot change a first-attempt record. Record
  reviewer provenance; an agent's verdict is not a human review.

Do not upload `.local/`, `record.json`, `result.json`, process logs,
worker state, transcripts or review packets. The existing v1 JSONL and
historical v1 comparisons remain separate from this measurement.
