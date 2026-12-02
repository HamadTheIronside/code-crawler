# ![Code Crawler](site/public/banner.svg)

Code Crawler watches committed TypeScript from a local worker and reports bugs
with revision-pinned evidence. Read findings in the browser or CLI; test
branches stay local.

[Project site](https://hamadtheironside.github.io/code-crawler/) ·
[Documentation](https://hamadtheironside.github.io/code-crawler/docs/) ·
[Read the guides in this checkout](site/src/content/docs/docs/README.md)

Contributing a feature? [Baseline all selected profiles first, then develop each slice with TDD.](AGENTS.md)

## Run locally

From the checkout, with Git and Node 24.15+ (24.x) or 26+:

```sh
npm ci
npm run build -w @code-crawler/web
node apps/cli/main.mjs start
```

Open the loopback `url` it prints and choose **Watch a repository**.
`node apps/cli/main.mjs stop` shuts down the worker.
[See a finding and its Memory map](site/src/content/docs/docs/guides/results/README.md).

Choose **Settings → Skill checks** to run a Markdown review skill such as
[No AI Slop](https://github.com/petergyang/no-ai-slop) through your configured Pi model.
[Install a pinned skill, preview its file scope, and enable it on a watch](site/src/content/docs/docs/guides/checks/README.md).

Choose **Usage** for the selected repository's saved inspections and model usage.
The same report is available with `node apps/cli/main.mjs get-usage --repo <id>`
and `GET /v1/usage?repo=<id>`. Optional `--from` and `--to` dates (`YYYY-MM-DD`)
are inclusive UTC dates. All time includes undated work. A Pi investigation is a
revision and check version; each saved retry is an attempt. Counts of assistant
turns and token totals come from recorded responses, not estimates of HTTP
requests or account billing. Reading usage never starts an inspection.

## Model and effort comparison

The expanded benchmark measures the **same crawler and prompt** under the
operator’s selected models and reasoning efforts. It uses 17 bug/control
pairs. [Read the per-case results](https://hamadtheironside.github.io/code-crawler/docs/guides/benchmark/)
or [inspect the measured report and replay commands](evals/benchmark/report.md).

<!-- snapshot-matrix -->
![Detected and strictly supported bugs by model and effort. The numeric table follows.](site/public/profile-comparison.svg)

Each of 16 settings was scored on the same 17 labeled bugs and 17 clean controls. Across those first attempts, the scorer credited 131/272 bug observations as detected, including 37/272 with strict source support. The crawler flagged 54/272 clean-control observations.

<details><summary>Exact matched outcomes and control flags</summary>

| Model · effort | Detected / labeled | Strict / labeled | Controls flagged |
| --- | --- | --- | --- |
| gpt-6.2-astra · high | 7/17 | 2/17 | 2/17 |
| gpt-6.2-astra · low | 6/17 | 1/17 | 4/17 |
| gpt-6.2-astra · medium | 6/17 | 2/17 | 2/17 |
| gpt-6.2-astra · xhigh | 7/17 | 2/17 | 3/17 |
| gpt-6.2-astra · max | 8/17 | 2/17 | 3/17 |
| gpt-6.1-terra · high | 9/17 | 3/17 | 3/17 |
| gpt-6.1-terra · none | 9/17 | 3/17 | 4/17 |
| gpt-6.1-terra · low | 10/17 | 3/17 | 1/17 |
| gpt-6.1-terra · medium | 9/17 | 3/17 | 2/17 |
| gpt-6.1-terra · xhigh | 11/17 | 4/17 | 3/17 |
| gpt-6.1-terra · max | 8/17 | 2/17 | 4/17 |
| gpt-6.2-sol · high | 8/17 | 2/17 | 4/17 |
| gpt-6.2-sol · low | 10/17 | 3/17 | 4/17 |
| gpt-6.2-sol · medium | 7/17 | 1/17 | 4/17 |
| gpt-6.2-sol · xhigh | 8/17 | 2/17 | 6/17 |
| gpt-6.2-sol · max | 8/17 | 2/17 | 5/17 |

</details>

<details><summary>Full coverage, pending claims and measured costs</summary>

| Model · effort | Worker completed / planned | Scored / planned | Pending trials | Incomplete | Failed | Unverified | Unsupported | Unrun | Retries |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| gpt-6.2-astra · high | 34/34 | 34/34 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| gpt-6.2-astra · low | 34/34 | 34/34 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| gpt-6.2-astra · medium | 34/34 | 34/34 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| gpt-6.2-astra · xhigh | 34/34 | 34/34 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| gpt-6.2-astra · max | 34/34 | 34/34 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| gpt-6.1-terra · high | 34/34 | 34/34 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| gpt-6.1-terra · none | 34/34 | 34/34 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| gpt-6.1-terra · low | 34/34 | 34/34 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| gpt-6.1-terra · medium | 34/34 | 34/34 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| gpt-6.1-terra · xhigh | 34/34 | 34/34 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| gpt-6.1-terra · max | 34/34 | 34/34 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| gpt-6.2-sol · high | 34/34 | 34/34 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| gpt-6.2-sol · low | 34/34 | 34/34 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| gpt-6.2-sol · medium | 34/34 | 34/34 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| gpt-6.2-sol · xhigh | 34/34 | 34/34 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| gpt-6.2-sol · max | 34/34 | 34/34 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

**All planned labels and controls.** Pending claims await adjudication. Pending, unobserved, incomplete and unverified cases count neither as confirmed misses nor as quiet controls.

| Model · effort | Auto hits / planned labels | Auto strict / planned labels | Confirmed misses / planned labels | Pending issues / planned labels | Flagged / planned controls |
| --- | --- | --- | --- | --- | --- |
| gpt-6.2-astra · high | 7/17 | 2/17 | 10/17 | 0/17 | 2/17 |
| gpt-6.2-astra · low | 6/17 | 1/17 | 11/17 | 0/17 | 4/17 |
| gpt-6.2-astra · medium | 6/17 | 2/17 | 11/17 | 0/17 | 2/17 |
| gpt-6.2-astra · xhigh | 7/17 | 2/17 | 10/17 | 0/17 | 3/17 |
| gpt-6.2-astra · max | 8/17 | 2/17 | 9/17 | 0/17 | 3/17 |
| gpt-6.1-terra · high | 9/17 | 3/17 | 8/17 | 0/17 | 3/17 |
| gpt-6.1-terra · none | 9/17 | 3/17 | 8/17 | 0/17 | 4/17 |
| gpt-6.1-terra · low | 10/17 | 3/17 | 7/17 | 0/17 | 1/17 |
| gpt-6.1-terra · medium | 9/17 | 3/17 | 8/17 | 0/17 | 2/17 |
| gpt-6.1-terra · xhigh | 11/17 | 4/17 | 6/17 | 0/17 | 3/17 |
| gpt-6.1-terra · max | 8/17 | 2/17 | 9/17 | 0/17 | 4/17 |
| gpt-6.2-sol · high | 8/17 | 2/17 | 9/17 | 0/17 | 4/17 |
| gpt-6.2-sol · low | 10/17 | 3/17 | 7/17 | 0/17 | 4/17 |
| gpt-6.2-sol · medium | 7/17 | 1/17 | 10/17 | 0/17 | 4/17 |
| gpt-6.2-sol · xhigh | 8/17 | 2/17 | 9/17 | 0/17 | 6/17 |
| gpt-6.2-sol · max | 8/17 | 2/17 | 9/17 | 0/17 | 5/17 |

**Each setting’s scored first attempts.** Denominators may differ. Medians use known measurements only; n is the sample size.

| Model · effort | Detected / labeled | Strict / labeled | Controls flagged | Median seconds | Median tokens |
| --- | --- | --- | --- | --- | --- |
| gpt-6.2-astra · high | 7/17 | 2/17 | 2/17 | 22.08 (n=34) | 3,480 (n=33) |
| gpt-6.2-astra · low | 6/17 | 1/17 | 4/17 | 21.24 (n=34) | 3,362 (n=34) |
| gpt-6.2-astra · medium | 6/17 | 2/17 | 2/17 | 20.06 (n=34) | 3,364.5 (n=34) |
| gpt-6.2-astra · xhigh | 7/17 | 2/17 | 3/17 | 32.78 (n=34) | 3,589.5 (n=34) |
| gpt-6.2-astra · max | 8/17 | 2/17 | 3/17 | 73.32 (n=34) | 5,221.5 (n=34) |
| gpt-6.1-terra · high | 9/17 | 3/17 | 3/17 | 10.65 (n=34) | 3,329 (n=34) |
| gpt-6.1-terra · none | 9/17 | 3/17 | 4/17 | 9.22 (n=34) | 3,300.5 (n=34) |
| gpt-6.1-terra · low | 10/17 | 3/17 | 1/17 | 8.22 (n=34) | 3,266 (n=34) |
| gpt-6.1-terra · medium | 9/17 | 3/17 | 2/17 | 10.35 (n=34) | 3,273 (n=34) |
| gpt-6.1-terra · xhigh | 11/17 | 4/17 | 3/17 | 12.87 (n=34) | 3,407.5 (n=34) |
| gpt-6.1-terra · max | 8/17 | 2/17 | 4/17 | 44.57 (n=34) | 4,643 (n=34) |
| gpt-6.2-sol · high | 8/17 | 2/17 | 4/17 | 16.57 (n=34) | 3,634 (n=34) |
| gpt-6.2-sol · low | 10/17 | 3/17 | 4/17 | 11.91 (n=34) | 3,407 (n=34) |
| gpt-6.2-sol · medium | 7/17 | 1/17 | 4/17 | 13.45 (n=34) | 3,514.5 (n=34) |
| gpt-6.2-sol · xhigh | 8/17 | 2/17 | 6/17 | 20.61 (n=34) | 3,815.5 (n=34) |
| gpt-6.2-sol · max | 8/17 | 2/17 | 5/17 | 39.12 (n=34) | 4,759.5 (n=34) |

</details>

The active Sol series is `gpt-6.2-sol`. Earlier `gpt-6.1-sol` observations are superseded and excluded from active scores.

<details><summary>Which model and effort settings were available?</summary>

16 distinct selections returned a successful response on this Codex account. 3 additional probes mapped Pi’s `minimal` to an already counted `low`. The requests identify the outgoing model and effort; no independent server model ID was returned.

| Requested model | Accepted settings (Pi → Codex) | Aliases | Unavailable in Pi |
| --- | --- | --- | --- |
| gpt-6.2-astra | low, medium, high, xhigh, max | minimal → low | off, ultra |
| gpt-6.2-terra | — | — | off, minimal, low, medium, high, xhigh, max, ultra |
| gpt-6.1-terra | off → none, low, medium, high, xhigh, max | minimal → low | ultra |
| gpt-6.2-sol | low, medium, high, xhigh, max | minimal → low | off, ultra |

</details>

**Separate lifecycle evidence:** The model-backed lifecycle experiment observed 128/128 first-attempt histories: 39 passed, 67 failed and 22 had incomplete evidence. [Read the lifecycle results](https://hamadtheironside.github.io/code-crawler/docs/guides/benchmark/#lifecycle-eight-repository-histories).
<!-- /snapshot-matrix -->

## Historical deterministic check comparison

![Grounded findings for two versions of the documented-charge check. Counts follow.](site/public/charge-comparison.svg)

<!-- charge-study -->
Grounded findings rose from 1/2 to 2/2 labeled bugs. Both versions returned no findings on 2/2 clean controls.
<!-- /charge-study -->
Historical deterministic checks on the same fixtures, rescored with v4;
[cases and methodology](site/src/content/docs/docs/guides/evals/README.md#matched-fixture-comparison).

[Build the website](site/README.md) · [Apache License 2.0](LICENSE)
