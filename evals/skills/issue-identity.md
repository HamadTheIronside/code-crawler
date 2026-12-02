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
