---
title: Read the results
description: Follow a finding to its evidence, navigate Memory and read check diagnostics.
slug: docs/guides/results
---
Use the repository selector to choose a watch. Reading a finding does not run
a check: both clients show records the headless worker has already saved.

## Findings

Open a row to inspect the claim and its evidence. **Read source** opens the
cited file at the original commit, even if the file was later renamed. In this
fixture the comment says “2%” while the implementation and test agree on a
flat 500. The test is what distinguishes a stale comment from a wrong return
value.

![Findings detail: the stale fee comment, the pinned pricing function and the contract test that expects 500.](../../../../../assets/finding.webp)

*Firefox, local worker UI. The built-in check produced this report from the
public fee-policy fixture with a checkout function added.*

Search by summary, path, symbol or tag. Filter by tag or status, or add,
remove and rename tags on the finding. A finding that disappears without a
confirmed correction can become **needs recheck**. A confirmed correction
includes evidence from the new revision. Some reports include a local
regression-test branch with base, tip, command, expected and actual
values, output and diff. These branches are evidence and stay local.

## Memory

Choose **Memory** to see how named top-level TypeScript functions connect
across the watched repository's workspaces. Select a feature in the graph
or the **Feature** selector, then follow **Observed calls** to a caller or
callee. Both paths lead to the same cited source.

![Memory shows checkout calling fee, with the selected checkout function and the line containing the call.](../../../../../assets/memory.webp)

*The same fixture in Memory. The worker observed one call from `checkout`
to `fee`; the graph and the list below it describe the same edge.*

Source-derived summaries, optional Pi interpretations and coverage gaps are
separate. An unresolved call is a gap, not evidence that no call exists.
Changes to a callee can invalidate an explanation in an unchanged caller.

## Settings

Check the watched branch, last and next Git and release polls, current
Pi model, check status and diagnostics. Expand a run to see its examined
sources. An incomplete check may indicate unavailable credentials, an optional
tool or missing evidence; it does not count as a clean inspection.
You can change polling intervals here. Model selection belongs in Pi.

## Read the same records in the CLI

Replace `ID`, `ISSUE_ID`, `RUN_ID`, `SHA` and `PATH` with values from the watch and report.

```sh
node apps/cli/main.mjs list-issues --repo ID
node apps/cli/main.mjs get-finding-markdown --repo ID --issue ISSUE_ID > finding.md
node apps/cli/main.mjs list-findings --run RUN_ID
node apps/cli/main.mjs get-source --repo ID --revision SHA --path PATH
node apps/cli/main.mjs get-memory --repo ID
```

`list-issues` follows persistent findings across runs. `list-findings` reads an
immutable inspection. Use `get-check-run --id RUN_ID` to read the run itself.

To share one finding, expand it in **Findings** and choose **Copy Markdown**,
or pass its `id` from `list-issues` to `get-finding-markdown`. Both give you the
same claim, inspected commit and cited evidence. A known GitHub, GitLab or
Bitbucket watch links to the recorded commit; local watches keep the path and
lines as text. If the browser cannot write to the clipboard, the text is
selected for manual copying. Nothing is posted to the repository.

`get-changes --since CURSOR` waits for a new worker change cursor.
`node apps/cli/main.mjs --help` lists operations from the shipped OpenAPI file,
even when the worker is down. The browser uses a generated client for that
[same contract](https://github.com/HamadTheIronside/code-crawler/blob/main/packages/protocol/openapi.yaml).
