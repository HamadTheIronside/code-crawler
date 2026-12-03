# One saved finding → Markdown

Before product: `e8305f6fa5bdec38ab6071926298c632dbd96be4`. Cases and scorer: `replay.mjs` in this directory. This is a deterministic product comparison, **not an inference benchmark**.

The supported paths at baseline are `list-issues --repo ID` (search/tag, JSON across observations), `list-findings --run ID` (tag, JSON in one run), `get-check-run`, and revision-scoped source/diff reads. The ordinary CLI discovers operations from the shipped OpenAPI file. The Findings row opens the recorded claim, citations, source and correction in `IssueDetail`; neither client can hand off one saved issue as Markdown.

## Frozen inputs and cases

Use the first saved attempt of `fee-policy` and `fee-clean` for each of the 16 Pi/openai-codex selections: `gpt-6.2-astra` and `gpt-6.2-sol` low, medium, high, xhigh, max; `gpt-6.1-terra` none (Pi off), low, medium, high, xhigh, max. Luna unavailable; no substitute. `freeze.mjs` checks every saved turn, copies its original receipt and records its SHA-256, run ID and usage privately. These are historical attempts; response-side model can be unknown. The replay itself uses no provider, tokens, Git fetches or live worker state.

- **saved**: replay the unmodified saved run and finding, read it using the ordinary CLI, and open the actual Findings row in Firefox. Require the exact claim summary, inspected SHA, relative paths/lines and excerpts. Local-only output has no remote link. Require identical selectable browser and CLI text when clipboard is unavailable. Also probe the worker route independently.
- **clean**: replay the setting's separate `fee-clean` receipt. The old and new list commands must both return zero observations/issues. Where the export exists, requesting the other repo's issue must yield 404.
- **edge** (shared once, not 16 historical records): synthetic corrected issue with independent observation/fix SHAs, fenced source, Markdown punctuation, secret and path sentinels, a sibling issue and a browsable GitHub watch. Require both commits, correction evidence, an encoded immutable line-range link, safe source fencing and no private fields.
- **legacy** (shared once): saved finding without optional claim details, test evidence or citations. Require the summary, inspected commit and explicit missing evidence.

All semantic checks are boolean. Missing operation/action is **absent**, with null quality score; controls still run. An existing interface that returns incorrect content is **fail**. Keep stdout, stderr, per-probe elapsed times, Firefox results, version and build privately. Run the same revision of this directory against each product build (`npm ci`, `npm run build -w @code-crawler/web`):

```sh
node evals/finding-markdown/freeze.mjs "$ORIGINAL_SNAPSHOTS" "$SOL62_SNAPSHOTS" "$PRIVATE_INPUTS"
node evals/finding-markdown/replay.mjs "$PRIVATE_INPUTS" "$NEW_PRIVATE_OUTPUT_DIRECTORY" "$PRODUCT_SHA"
```

The first two arguments to freeze are the respective `snapshots` directories. Product SHA names the product sources, which may have a separate evaluator-only commit on top. The worker starts empty on loopback; the isolated store is populated after startup so nothing polls providers or the recorded remotes. Saved issues use real `recordIssues` semantics. This replay measures the resulting handoff, not detection quality, remote availability, or clipboard support on every platform.
