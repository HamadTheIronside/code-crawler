# What the frozen crawler found

Every active setting completed the same 34 snapshot inspections: 17 labeled
bugs and 17 paired controls. Across 16 settings the scorer credited **131
of 272 bug observations**, of which **37 of 272** met the strict source
citation test. **54 of 272 control observations** produced at least one
finding. These denominators repeat the same cases across settings; they do
not represent 272 different bugs. All 544 observations were first attempts.

| Codex model | Provider effort | Detected / 17 | Strict / 17 | Controls flagged / 17 | Median check seconds | Median reported tokens (n) |
|---|---|---:|---:|---:|---:|---:|
| Astra 6.2 | low | 6 | 1 | 4 | 21.2 | 3,362 (34) |
| Astra 6.2 | medium | 6 | 2 | 2 | 20.1 | 3,364.5 (34) |
| Astra 6.2 | high | 7 | 2 | 2 | 22.1 | 3,480 (33) |
| Astra 6.2 | xhigh | 7 | 2 | 3 | 32.8 | 3,589.5 (34) |
| Astra 6.2 | max | 8 | 2 | 3 | 73.3 | 5,221.5 (34) |
| Terra 6.1 | none (Pi `off`) | 9 | 3 | 4 | 9.2 | 3,300.5 (34) |
| Terra 6.1 | low | 10 | 3 | 1 | 8.2 | 3,266 (34) |
| Terra 6.1 | medium | 9 | 3 | 2 | 10.3 | 3,273 (34) |
| Terra 6.1 | high | 9 | 3 | 3 | 10.6 | 3,329 (34) |
| Terra 6.1 | xhigh | 11 | 4 | 3 | 12.9 | 3,407.5 (34) |
| Terra 6.1 | max | 8 | 2 | 4 | 44.6 | 4,643 (34) |
| Sol 6.2 | low | 10 | 3 | 4 | 11.9 | 3,407 (34) |
| Sol 6.2 | medium | 7 | 1 | 4 | 13.4 | 3,514.5 (34) |
| Sol 6.2 | high | 8 | 2 | 4 | 16.6 | 3,634 (34) |
| Sol 6.2 | xhigh | 8 | 2 | 6 | 20.6 | 3,815.5 (34) |
| Sol 6.2 | max | 8 | 2 | 5 | 39.1 | 4,759.5 (34) |

All time medians use 34 check wall times. On Astra high, `lost-update-clean`
had two unmetered turns and three metered turns (3,285 known tokens); the
trial total is null. The 33 known totals determine that profile's median.
One trial per case/setting cannot establish a stable ranking. In particular,
raising effort to max did not consistently improve detection or grounding.

## What the totals hide

- On the four original, more structured bug families, detection was 64/64
  and strict support was 22/64; their controls were quiet 64/64 times. On
  the twelve new synthetic families plus one historical regression, detection
  was 67/208, strict support 15/208, and 54/208 controls were flagged.
- Every setting received credit for the changed return contract and unused
  route; none received strict citation credit on either. An exact-source
  finding can still fail the strict test if a required anchor is absent or
  a cited statement is outside the pinned label. An uncredited claim is not
  necessarily a wrong diagnosis: the frozen [rubric](../snapshot-benchmark.md#scoring-and-review)
  recognizes specific structured assertions and evidence. There was no
  post-hoc semantic regrading.
- For the [historical shallow-fetch regression](../snapshot-benchmark.md#historical-projection),
  the independent Git oracle reproduced the old failure and verified the
  fix on the matched source blobs. The model had only committed source and
  the static graph. The scorer credited the targeted fault on **0/16** buggy
  inspections. **15/16** fixed controls were flagged for something; Terra
  medium was quiet. “Flagged” means any submitted finding, not necessarily
  an allegation of the same shallow-fetch problem.
- No automatic observation was pending adjudication. The private packet
  exporter at `6e03681bbac3b58508bc5209d8f4100c2a94ff27` examined both
  snapshot receipt roots and emitted zero eligible packets. There were no
  manual verdicts, substitution runs, or post-result changes to the scorer.

## What persisted through history

All **128** active model-bearing scenario replays finished and had verified
selection evidence. The scorer returned **39 passed, 67 failed and 22
incomplete**. These are scenario verdicts, not additional bug observations.
The `passed / failed / incomplete` assertion counts are available by
dimension in the public lifecycle data.

| Scenario | Passed | Failed | Incomplete | What distinguished the result |
|---|---:|---:|---:|---|
| Introduction → unrelated edit → fix → reintroduction | 0 | 16 | 0 | All 16 failed to reopen the previously corrected identity; all detection assertions passed. |
| Rename | 6 | 10 | 0 | Moving the reader could produce duplicate issue records. |
| Partial fix | 1 | 15 | 0 | Both identity and evidence for the narrower remaining fault were tested. |
| Preexisting bug | 0 | 10 | 6 | First sighting did not by itself establish the pre-watch introduction. |
| Independent regressions | 0 | 16 | 0 | All detected the faults, but the fix-resolution assertion failed at every setting. |
| Broken revision between polls | 0 | 0 | 16 | The worker did not inspect the deliberately skipped revision. |
| Interrupt and recover | 16 | 0 | 0 | The same pinned revision completed exactly once after worker death. |
| Idle polls and restarts | 16 | 0 | 0 | All 64 unchanged actions retained the same receipt and triggered zero new check entries or model calls. |

The watched-revision coverage was 288/304 across settings: the 16 missing
revisions were the intentionally skipped intermediate revision, once per
setting. Real worker checks and model submissions ran in the programmed
poll/restart sequence. The separate deterministic replay is not included
in either active denominator.

## Audit and replay

The raw/candidate data stay private. The public allow-listed files retain
first-attempt status, per-case outcomes, timing, reported usage, retry
history, and the original frozen plan order:

| Cohort | Snapshot | History |
|---|---|---|
| Original (active Astra/Terra, historical Sol 6.1) | [results.json](results.json) · `df0ed12` | [lifecycle.json](lifecycle.json) · `d679c13` |
| Active Sol 6.2 | [results.json](sol-6.2/results.json) · `75c4f0e` | [lifecycle.json](sol-6.2/lifecycle.json) · `75c4f0e` |

Snapshotted inputs include the crawler fingerprint `9560e3cd…b4c13cfe`,
prompt `3:b3714717e907`, scorer `5` (`c2988f9a…93af8f68e`), corpus
`snapshot-2` and case/label/oracle digests. Both history cohorts use
`parcel-history-v1`, `history-transitions-v1`, fingerprint `b5c6b9b2…a6896efd`.
The [equivalence receipt](sol-6.2/equivalence.json) contains the full hashes
and both immutable plan digests. All profiles used Pi 1.7.0, Git 2.43.0,
Node 24.22.2 and TypeScript 5.9.3.

The superseded Sol 6.1 sample contains 42 completed snapshot and 12 observed
history receipts. Other planned Sol 6.1 cells remain explicitly unrun; none
were relabeled or included above. The original 6.1 high baseline was run
fresh. Sol 6.1 snapshot tokens are fully metered on 41/42 observations
(157,570 total); the other has 4,282 known tokens and one unmetered turn.
Before cutover, recorded Sol 6.1 history usage was 176,867 tokens across
unique persisted runs. This is not a billing estimate.

For exact collection/allowlist and frozen-export commands, see
[method.md](method.md#replay-and-export). To print the active snapshot
summary directly from the final public files, from the repository root:

```bash
node --input-type=module - <<'NODE'
import { readFileSync } from 'node:fs';
const files = ['evals/benchmark/results.json', 'evals/benchmark/sol-6.2/results.json'];
const profiles = files.flatMap(file => JSON.parse(readFileSync(file, 'utf8')).profiles);
console.table(profiles.filter(p => p.model !== 'gpt-6.1-sol').map(p => ({
  model: p.model, effort: p.effort, complete: p.summary.completed,
  detected: p.summary.bugsDetected, strict: p.summary.bugsSupported, bugs: p.summary.bugsEvaluated,
  flagged: p.summary.controlsFlagged, controls: p.summary.controlsEvaluated,
  medianMs: p.summary.medianElapsedMs, medianTokens: p.summary.medianTokens, metered: p.summary.metered,
})));
NODE
```
