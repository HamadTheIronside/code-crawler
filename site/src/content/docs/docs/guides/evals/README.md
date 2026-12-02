---
title: Run and write evals
description: Score persisted findings on labeled Git fixtures, add a clean control and compare operator-selected Pi profiles.
slug: docs/guides/evals
---
An eval asks what the worker actually reported at a known commit. Each trial
gets a fresh Git repository and SQLite database. The scorer reads the recorded
run and findings over the worker's API; labels are outside the investigator.

For measured model-and-effort comparisons, per-case outcomes, the blind Git
regression and lifecycle coverage, see the [benchmark report](../benchmark/).

## Run the deterministic suite

From a checkout with `npm ci` complete:

```sh
npm run typecheck
npm test
npm run eval -- --out .local/current.jsonl
npm run compare -- evals/history/red.jsonl evals/history/green.jsonl
```

The default eval uses the built-in source checks and makes no model calls.
The included local-only cases run their independent contract tests inside a
Linux user and network namespace (`unshare -Urn`). Without working user
namespaces those trials are incomplete. A passing suite exits 0; a missed
claim, false alarm, unsupported finding, duplicate or incomplete trial exits 1.

The checked-in synthetic histories illustrate how a check changed. In the
`named-charge` case the earlier check could not resolve the numeric return of
`HANDLING_CENTS`. The revised check cited the definition and identified the
stale policy; the clean cases stayed quiet. Those are deterministic check
results, not a model benchmark.

## Matched fixture comparison

The [archived chart](https://github.com/HamadTheIronside/code-crawler/blob/7122f005/site/public/charge-comparison.svg) compares the historical `documented-charge`
check **1.0.0** with **1.1.0** on the same four synthetic inputs. Each pair
has the same pinned fixture revision and v1 label. The original
[red](https://github.com/HamadTheIronside/code-crawler/blob/main/evals/history/red.jsonl)
and [green](https://github.com/HamadTheIronside/code-crawler/blob/main/evals/history/green.jsonl)
histories used scorers v1 and v2 respectively. For this chart, both sets of
saved findings were scored again with [one scorer, v4](https://github.com/HamadTheIronside/code-crawler/blob/d3242d9/evals/score.ts); all four trials on
each side were complete and their independent contract tests passed.

| Fixture (revision) | Expected | Check 1.0.0 | Check 1.1.0 |
| --- | --- | --- | --- |
| `fee-policy` (`82a5483ee`) | Stale fee comment | Grounded | Grounded |
| `named-charge` (`ee678417f`) | Stale handling comment | Missed | Grounded |
| `fee-clean` (`bbc6257db`) | No findings | Quiet | Quiet |
| `named-clean` (`d42222fef`) | No findings | Quiet | Quiet |

A grounded finding needs both the expected claim and source evidence.
“Quiet” means zero reported findings on a completed clean case. The **two
labeled bugs** supply the bar denominators; the **two clean controls**
are counted separately. The earlier `initial.jsonl` covered only the fee
pair, so it is not the baseline for this comparison. This is a fixed
historical regression study, not the current suite's coverage or a Pi run.
To reproduce the published counts with root dependencies installed:

```sh
node site/scripts/charge-study.mjs --check
```

## Add a labeled case

1. Copy an `evals/cases/<id>/` directory and give it a new ID. Put only
   investigator-visible source and tests in `snapshot/`. Use regular files;
   the fixture must not contain links or `.git`. Test programs are trusted
   operator code.
2. In `case.json`, specify `labelVersion`, `check`, test file paths,
   `localOnly`, and the expected structured claims and unique source anchors.
   Keep the labels outside the snapshot. Include a clean control where the
   tempting allegation is wrong.
3. Run the eval before changing the check. Inspect the miss or false alarm,
   update the check, then run the same cases and controls again.

Scorer v4 retains v3’s requirement for all labeled facts in each claim, including both numeric
outcomes when specified. Extra structured detail is allowed. A citation must
match the actual lines at the revision and cover a unique relevant anchor;
focused surrounding TypeScript syntax is permitted. Citations cannot supply a
fact absent from the claim. Qualified callees can match when the pinned
TypeScript binding proves their identity; a span may cover multiple anchored
statements or a relevant aliased import. Use `labeling: "partial"` for a review queue with
unknown extra findings rather than treating every extra as a false alarm.

Private cases can live outside the checkout:

```sh
npm run eval -- --cases /path/to/cases --out .local/private.jsonl
```

JSONL history can contain source excerpts and diagnostics. Keep private
observations out of version control; only synthetic history belongs in
`evals/history/`.

## Compare model and effort profiles

Configure your own exact Pi provider/model pairs in a local file, for example
`.local/profiles.json`. This template defines two efforts on the same model;
choose efforts that your model supports. Omit `effort` to use Pi's setting;
omit `cases` to run the full selected case directory.

```json
{
  "profiles": {
    "first": { "provider": "YOUR_PROVIDER", "model": "YOUR_MODEL", "effort": "low", "cases": ["fee-policy", "fee-clean"] },
    "second": { "provider": "YOUR_PROVIDER", "model": "YOUR_MODEL", "effort": "high", "cases": ["fee-policy", "fee-clean"] }
  }
}
```

```sh
npm run eval -- --profiles .local/profiles.json --profile first --out .local/first.jsonl
npm run eval -- --profiles .local/profiles.json --profile second --out .local/second.jsonl
npm run compare -- --mode profiles .local/first.jsonl .local/second.jsonl
```

Each invocation uses just the named profile and a fresh output file.
For a `localOnly` case, the selected model endpoint must be loopback. Only
if you intend to send those fixtures to your chosen remote model, explicitly
add `--allow-remote-local-cases` to that eval command. The independent
contract test still runs in its network-isolated namespace. No profile edits
Pi's defaults or silently falls back to another provider.

The scorer evaluates `pi-review` findings against the same source anchors.
History distinguishes requested effort from observed effort; unsupported effort
is incomplete before inference. Unreported effort stays unknown. Elapsed
inspection time excludes setup and the independent contract test. Token totals
come from recorded Pi turns; missing or ambiguous counts remain `null`, not
zero or an estimated bill.

Profile comparison holds revision, labels, scorer, prompt and crawler build
fixed. It shows misses, grounded detections, control false alarms, inspection
time and tokens. It does not award gains to incomplete trials or unmatched
settings. For a build comparison, keep the same profile:

```sh
npm run compare -- --mode builds .local/first.jsonl .local/next-build.jsonl
```

Older v1 histories are readable without backfilling measurements.

## Test clients and packaging

The eval measures findings. The client proofs separately exercise the local
tarball, worker API, browser and CLI:

```sh
npx playwright install firefox
npm run check:generated
npm run test:contract
npm run test:design
npm run test:web
```

`npm run generate` regenerates the browser's Orval client from
`packages/protocol/openapi.yaml`. The CLI reads that same contract. In a
logged-in native user session, set `CRAWLER_TEST_NATIVE_STARTUP=1` for the
service-manager portion of `test:contract`.
