# Same-passage skill finding identity

PR #1 review, [discussion 4770526603](https://github.com/HamadTheIronside/code-crawler/pull/1#discussion_r4770526603).
Before build: `68ea3a9e7c865bd41881107c25e9adbec9488e3a`.
The cases and scoring assertions are in [the identity test](../../tests/skill-identity.test.ts).

| Input | Expected observation |
| --- | --- |
| DPM and RPM claims, same check, claim kind, section and cited line | Two keys in one report and the same two keys when submitted separately or in reverse order. Both findings retain the exact SHA, line and excerpt. |
| Same structured claim, reworded summaries/keys, reordered object fields, moved line | Same key; submitting the identical issue twice is rejected. |
| Distinct terms `C++` and `C#` | Two keys; significant punctuation survives. |
| Skill report with only kind/subject; ordinary `pi-review` report | Exact old passage key for the former; submitted key for the latter. |
| Historical DPM receipt and manual tag; DPM/RPM batch, RPM alone, restart, reversed batch | Two persistent issue IDs. The historical DPM ID, tag and observation survive. RPM has its own lifecycle; the tag does not transfer. |

This is a post-submission comparison: fixed reports pass through the same Pi
report validator and the worker's real persistence/API. It does not measure
whether a model would submit either finding. Run once per build; each selection
below references that **one shared deterministic result**. No live calls, token
usage or quality scores are attributed to any row.

| Codex model | Outbound effort | Before / after evidence |
| --- | --- | --- |
| gpt-6.2-astra | low | Shared identity test |
| gpt-6.2-astra | medium | Shared identity test |
| gpt-6.2-astra | high | Shared identity test |
| gpt-6.2-astra | xhigh | Shared identity test |
| gpt-6.2-astra | max | Shared identity test |
| gpt-6.1-terra | none | Shared identity test |
| gpt-6.1-terra | low | Shared identity test |
| gpt-6.1-terra | medium | Shared identity test |
| gpt-6.1-terra | high | Shared identity test |
| gpt-6.1-terra | xhigh | Shared identity test |
| gpt-6.1-terra | max | Shared identity test |
| gpt-6.2-sol | low | Shared identity test |
| gpt-6.2-sol | medium | Shared identity test |
| gpt-6.2-sol | high | Shared identity test |
| gpt-6.2-sol | xhigh | Shared identity test |
| gpt-6.2-sol | max | Shared identity test |

### Results and replay

The first five cases were frozen in `1d117322c368b08708895c052d50c5af4152d3e0`.
On the unchanged worker at 14:57:11 UTC (2026-12-02), two controls passed and
three assertions failed: separate DPM/RPM facts had the same key, `C#` was
rejected as a duplicate, and the worker had zero open issues after a two-claim
submission. Two further controls caught problems in intermediate fixes:

- [Conflicting older observations](../../tests/skill-identity-legacy.test.ts):
  using only the latest report incorrectly kept the old tagged issue open
  (15:04:32). Historical ownership now requires agreement across saved runs.
- [Paraphrased facts](../../tests/skill-identity-wording.test.ts): hashing all
  claim fields split one target (15:11:07); counting `fix: "RPM"` as a new
  target accepted a duplicate DPM diagnosis (15:15:03).

On the final seven assertions, the pre-fix worker passed **3/7** (15:16:05,
1.679 s); candidate `22d15f948985e0e4818a87f6777e51198118467e` passed **7/7**
(15:17:24, 2.496 s). Times are whole local test suite durations, not model
latency. `npm run typecheck` passed. To replay from a checkout containing the
fix and tests, with Node 24.22.2 and Git 2.43.0:

```sh
before=$(mktemp -d)
git worktree add --detach "$before" 68ea3a9e7c865bd41881107c25e9adbec9488e3a
git archive HEAD -- 'tests/skill-identity*.test.ts' | tar -x -C "$before"
(cd "$before" && npm ci && PI_OFFLINE=1 node --test tests/skill-identity*.test.ts) # expected exit 1
npm ci
PI_OFFLINE=1 node --test tests/skill-identity*.test.ts
```

### Compatibility

The discriminator uses literal strings or numbers from structured facts that
name a narrower target **inside** a cited excerpt. It ignores suggested keys,
summaries, tags, field names/order, `actual`, `promised` and `fix`. Without
different grounded targets in the submitted facts, the worker cannot infer
distinct issues from prose alone; duplicate findings within one submission stay rejected.
Ordinary `pi-review` keys and the model-facing schema and prompt are unchanged.

A fresh skill finding can have a different key from the old algorithm. On a
recheck of an existing issue, the worker retains its old key, issue ID and tags
when its saved observations identify the same target. Contradictory historical
targets leave the old issue and its tags in **needs recheck**; new distinct
issues receive their own IDs. Already lost observations cannot be reconstructed.
This upgrade does not rewrite recorded findings or the published writing scores.
