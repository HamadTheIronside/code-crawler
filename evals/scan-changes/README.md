# What changed since the previous scan?

On a watched repository's **Findings** page, open **Compare saved scans**. Each check has links to the two saved run receipts (including their full commit IDs). Expand an issue for its earlier and current source citations. The same read-only report is available through `code-crawler get-scan-changes --repo ID`, or `GET /v1/scan-changes?repo=ID`. The CLI uses the selected repository if `--repo` is omitted.

The comparison is between **distinct watched heads**, which need not be adjacent Git commits. Each active, Git-triggered check must have a completed saved job of the **same check ID and version** at both revisions. A first scan is a baseline. An unfinished, failed, missing or different-version side is explicitly partial and contributes no transition counts. Other comparable checks can still report results. Unchanged polls and retries at the same SHA do not advance the baseline; repeated reads never run checks. Package-release polling is separate. Older stores without a saved head transition use the preceding distinct revision in first-queued job order, identified as `saved-order`, not reconstructed poll chronology.

`new` means a first report, not proof the code bug originated in that commit. `still-open` was found in both receipts; `seen-again` is a previously recorded identity that returns after absence. `corrected` requires an accepted explicit correction for the canonical issue at the current revision, backed by the saved check correction and its citations. An omitted open issue remains `unconfirmed` (Needs recheck) with its earlier evidence. Manual tag edits and immutable receipts are preserved.

## Frozen evaluation

- **Before product:** `e8305f6fa5bdec38ab6071926298c632dbd96be4`. **Case/scorer:** `a65894919a9e17f7d31ed9dcd3067d7c801256bc`, its direct child, changing only `evals/scan-changes/`. **After product:** `1d3b9b189b8900f867f2b1b9c2667b651fce3b3b`.
- Original private result file SHA-256s: before `4862b76a2a7291df5d32f7a7a7a7605f71aa7e97a48fe10a48d67aa472885f26`, after `ccad79598462f7c1a2d7630677bbf2a8d7cce8ec18450e4f8b40b6e9383fb46f`.
- `cases.json` pins the inputs and criteria. `matched.jsonl` has one result for every original profile × scenario pair, including the SHA-256 of the private input, actual recorded route/effort, original recorded usage where available, HTTP outcome, assertion outcomes, and deterministic replay elapsed time including isolated worker setup. No private source, paths, run IDs, or transcripts are exported. `controls.json` records seven separate shared Git/worker controls.
- **16 settings × 8 scenarios = 128 matched, distinct archived replay records.** Pi/openai-codex Astra 6.2 and Sol 6.2 low/medium/high/xhigh/max; Terra 6.1 none/low/medium/high/xhigh/max (Pi off sent none). Source: real first-attempt `parcel-history-v1` runs of the original worker build `9560e3c…13cfe`. No exact Luna setting was available. These records contain 191 current issue rows; 159 transitions were expected across comparable receipts. Source model behavior varies, but the operation under test only reads the already-saved records. **Zero new model calls** in the comparison. The retained original token/duration data do not measure transport retries or total billing; unknown is null. The response-model override was unreported; the recorded provider/model and outbound effort identified each setting.
- Before: **128/128 existing-read controls passed**, and **128/128 comparison requests returned `404 Unknown operation`**. This was an absent capability, not a model score. After: **128/128 each** for saved refs, transition identities, matching evidence/tags, repeat-read behavior and existing-read controls. Both sides used the same archived records/scorer. This tests deterministic presentation of these saved results, not finding quality or proof that the original model detections were correct.
- The real `documented-charge` control separately produced first-scan, partial, explicitly corrected, omitted, new, still-open, unchanged-poll, restart, rewind, and changed-version cases. It found four distinct dispositions in the completed comparison. Poll/restart/rewind kept the detector entry count at three until a version change. The archived model receipts alone do not prove genuine correction.

From the project root, on each pinned checkout (the evaluator-only child for the before build):

```sh
node evals/scan-changes/replay.ts "$FROZEN_HISTORY_DIR" "$FROZEN_SOL62_HISTORY_DIR" NEW_OUTPUT_DIR
```

The directories contain the original private `<model>-<effort>/<scenario>/1/replay/` archives. The driver opens each archived SQLite DB **read-only**, copies saved rows into a new empty isolated worker DB after startup, and uses the ordinary HTTP handlers. Nothing is pointed at a running operator worker. The two before/after `results.json` files contain the full measured public-projection fields for independent comparison; private archives are required to reproduce the setting-specific pass counts. The shared lifecycle and browser tests need no archive or model account.

## TDD and browser proof

| Slice | Observed RED before its change | GREEN on implementation |
|---|---|---|
| Worker, HTTP and generated CLI | `node --test tests/scan-changes.test.ts` reached a real watched repo and failed `404 {"error":"Unknown operation"} != 200`. | Same test passed: real correction, omission, stable tags, earlier/current refs, retry, restart and CLI JSON equality. |
| Watched Findings UI | After loading Findings, Firefox timed out locating the **Since the previous scan** region's `1 new` count. | Built app with `npm run build -w @code-crawler/web -- --logLevel warn`; `node --test tests/scan-changes.proof.ts` passed at 1280 and 360 pixels. Both receipt links resolved to their expected commits, both saved source revisions opened, and no new check entered. |
| Revisit an already cached head | An additional A → B → A → B test at `36fa8e8` got `new`, expected `seen-again`, on returning to B's original receipt. | `node --test tests/scan-changes.test.ts` passed after recording which runs existed before the current head arrival. Frozen all-setting comparison rerun afterward. |

Firefox proof starts a disposable loopback worker with fixture-only state, exercises the actual built UI, writes screenshots to `.local/scan-proof/`, and closes the worker. Example output: Firefox 159.0 opened previous commit `4d36f513c…` and current `f14f3c946…` at both widths. These test-created Git commits use local commit times, so their SHAs can change between runs.
