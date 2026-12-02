# Identity change: offline impact protocol

This comparison is fixed before the new identity implementation is integrated. Universe: all 208 first attempts for the historical `d138d702ab149c613aa60bd41f9fa0c9e31bebd6` worker in [the published export](../no-ai-slop/candidate.json), SHA-256 `2cae7d40e414337773e3a0ec43170f17622a46c99ee63f02836c72e1334fabe0`. The private ordered input manifest binds original worker DBs, investigations, every tool call, result and successful read to their receipts; SHA-256 `3ba43917ec14949a46799ca5becd83b60c3430d785b754839b840b147cdedd63`. Do not publish the join. All 16 historical settings appear independently; the replay is deterministic, without inference.

- Use every original accepted submission: 96 singletons (55 claims have fields beyond `kind/subject`, 41 do not) and 96 empty submissions, including the incomplete control. All 192 were accepted on the first submit; none had multiple findings. The remaining 16 were empty-scope operational abstentions with no submission. Keep all 112 zero-finding rows as context. Do not select by score.
- Replay the actual ordered tool calls with the original arguments through the old and combined worker skill boundary on the same committed tree/skill. Verify the trusted scoped read set **and contents** against original tool results. Compare every tool response's role, name, content, error flag and details, and the submit call's acceptance. Transport-generated identifiers/timestamps/durations may differ; do not normalize the claim, key, citations, evidence, coverage or ordinary textual feedback.
- Compare normalized **key values** themselves; classify changed, unchanged or indeterminate by initial group, case and setting. Everything except the scoped identity must agree: ordinary visible responses, findings after dropping the key, exact spans, diagnostics, coverage and existing score labels (including the two unresolved judgments). Preserve prior decisions; no inference, rejudgment or retry. Hold on any such difference.
- On a disposable copy of each affected historical worker store with a genuine historical issue, add an operator tag, persist the candidate recheck, and reopen the store. Verify preservation of original issue ID, tag, status, old receipt, and unique issue association with the new observation. Keep raw mappings, original calls, SQLite copies and joins private; publish aggregate counts only. The new synthetic collision and ambiguous-history controls are separate.

## Result on the combined worker

The [historical packed worker](../no-ai-slop/freeze.json) was compared with build `88d8f20043501a9c2ee73bd7c3b3ced0693991ea`, combining the identity fix at `22d15f9` and the retained-settings fix at `1ab9c74`. All 192 original submissions were accepted by both workers. The other 16 cells had no submission available for replay. The scripts made no hosted model calls; they replayed the historical tool sequence against the actual scoped Git snapshot.

| Original singleton claim | Fresh normalized key changed | Unchanged | Indeterminate |
|---|---:|---:|---:|
| Fields beyond kind and subject (55) | 34 | 21 | 0 |
| Kind and subject only (41) | 0 | 41 | 0 |
| **All 96** | **34** | **62** | **0** |

34 claims contained a qualifying narrower cited literal. **All 34 changed fresh keys retained their original persisted identity on upgrade.** Each affected cell was rechecked on a separate SQLite backup using the worker's normal store migrations, a distinct local profile to trigger an actual same-revision job, and an operator tag added before the recheck. Each had exactly one issue with the old ID and persisted key, old tag plus existing tags, open status, and a new observation. The original run and finding remained unchanged. After a real worker shutdown and restart, each still had the same issue, same new receipt and one attempt.

For all 384 build/submission comparisons, ordinary feedback and findings excluding the key also matched as JSON bytes after the documented envelope normalization. Read contents, exact citations, diagnostics, coverage, supplied instructions and tool declarations agreed. Reapplying the original blind decisions yielded the same 94 strictly supported detections, two unresolved positives, 95 silent completed controls, and one incomplete control. **These are carried-forward historical judgments, not newly measured model quality.** None of the originals had two findings or a rejected submission. The [separate collision and ambiguity cases](../skills/issue-identity.md) cover the intended change to formerly false duplicate feedback.

SHA-256 of concatenated private per-cell comparison receipts in sorted profile/case path order: `a8e214c9385fc770c0eb9b0c388400baa77347330d0c64432bad655543402d2b`. This identifies the audited bundle without publishing a per-finding mapping. The [fixture-only regression tests](../../tests/submission-impact.test.ts) exercise the replay peer and comparison rules without private data:

```sh
npm ci
PI_OFFLINE=1 node --test tests/submission-impact.test.ts tests/skill-identity*.test.ts tests/offline-skill-settings.test.ts
node evals/no-ai-slop/verify.mjs
```

For an authorized verifier with the private receipts and frozen manifest, `OLD_DIST` is `dist` in the retained historical tarball installation; `NEW_DIST` is `dist` built from an exact archive of `88d8f20` using `npm ci && npm run build:worker`. The output directory must be new and private. Use [the replay entrypoint](replay-impact.mjs):

```sh
node evals/pr1-revisions/replay-impact.mjs "$HISTORICAL_ROOT" "$PRIVATE_MANIFEST" "$OLD_DIST" "$NEW_DIST" "$NEW_PRIVATE_OUTPUT"
```
