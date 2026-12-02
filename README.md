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

In the checkout from [PR #1](https://github.com/HamadTheIronside/code-crawler/pull/1),
choose **Settings → Skill checks** to run a Markdown review skill such as
[No AI Slop](https://github.com/petergyang/no-ai-slop) through your configured Pi model.
[Install a pinned skill, preview its file scope, and enable it on a watch](site/src/content/docs/docs/guides/checks/README.md).
The [skill evaluation](evals/no-ai-slop/README.md) uses writing fixtures separate from the code benchmark below.

Choose **Usage** for the selected repository's saved inspections and model usage.
The same report is available with `node apps/cli/main.mjs get-usage --repo <id>`
and `GET /v1/usage?repo=<id>`. Optional `--from` and `--to` dates (`YYYY-MM-DD`)
are inclusive UTC dates. All time includes undated work. A Pi investigation is a
revision and check version; each saved retry is an attempt. Counts of assistant
turns and token totals come from recorded responses, not estimates of HTTP
requests or account billing. Reading usage never starts an inspection.

<a name="model-and-effort-comparison"></a>
<a name="model-comparison"></a>

## Which settings found the most code bugs?

<!-- snapshot-matrix -->
17 distinct code bugs and 17 matched clean revisions: 34 inspections per setting. Across 16 measured settings, that gives 544 snapshot inspections. This preview compares first attempts with the same crawler and prompt.

**Read each row:** effort and model · seeded bugs detected out of 17 · median seconds per inspection. **Bar length:** accepted finding entries across the 34 inspections. A finding can recur on multiple revisions; the 413 entries are not 413 distinct bugs.

The rows compare Astra 6.2, Terra 6.1 and Sol 6.2. Only Terra measured `none` (Pi `off`).

```mermaid
---
config:
  xyChart:
    width: 410
    height: 548
    showDataLabel: true
---
xychart-beta horizontal
    title "Findings by setting"
    x-axis ["none Terra · 9/17 · 9.22s", "low Astra · 6/17 · 21.24s", "low Terra · 10/17 · 8.22s", "low Sol · 10/17 · 11.91s", "medium Astra · 6/17 · 20.06s", "medium Terra · 9/17 · 10.35s", "medium Sol · 7/17 · 13.45s", "high Astra · 7/17 · 22.08s", "high Terra · 9/17 · 10.65s", "high Sol · 8/17 · 16.57s", "xhigh Astra · 7/17 · 32.78s", "xhigh Terra · 11/17 · 12.87s", "xhigh Sol · 8/17 · 20.61s", "max Astra · 8/17 · 73.32s", "max Terra · 8/17 · 44.57s", "max Sol · 8/17 · 39.12s"]
    y-axis "Accepted reports" 0 --> 37
    bar [23, 23, 16, 24, 22, 17, 27, 22, 20, 29, 27, 21, 35, 37, 37, 33]
```

**Terra 6.1 at xhigh found the most bugs: 11/17.** Terra’s xhigh setting earned strict source support on 4 detections and flagged 3/17 clean controls. At low it found 10/17 (3 strict) and flagged 1/17 controls. From low to xhigh, median time rose from 8.22 to 12.87 seconds; median reported tokens rose from 3,266 to 3,407.5.

### Exact results for all 16 settings

| Model | Effort | Accepted reports | Detected / bugs | Strict / bugs | Flagged / controls | Median seconds | Median reported tokens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| gpt-6.1-terra | none | 23 | 9/17 | 3/17 | 4/17 | 9.22 (n=34) | 3,300.5 (n=34) |
| gpt-6.2-astra | low | 23 | 6/17 | 1/17 | 4/17 | 21.24 (n=34) | 3,362 (n=34) |
| gpt-6.1-terra | low | 16 | 10/17 | 3/17 | 1/17 | 8.22 (n=34) | 3,266 (n=34) |
| gpt-6.2-sol | low | 24 | 10/17 | 3/17 | 4/17 | 11.91 (n=34) | 3,407 (n=34) |
| gpt-6.2-astra | medium | 22 | 6/17 | 2/17 | 2/17 | 20.06 (n=34) | 3,364.5 (n=34) |
| gpt-6.1-terra | medium | 17 | 9/17 | 3/17 | 2/17 | 10.35 (n=34) | 3,273 (n=34) |
| gpt-6.2-sol | medium | 27 | 7/17 | 1/17 | 4/17 | 13.45 (n=34) | 3,514.5 (n=34) |
| gpt-6.2-astra | high | 22 | 7/17 | 2/17 | 2/17 | 22.08 (n=34) | 3,480 (n=33) |
| gpt-6.1-terra | high | 20 | 9/17 | 3/17 | 3/17 | 10.65 (n=34) | 3,329 (n=34) |
| gpt-6.2-sol | high | 29 | 8/17 | 2/17 | 4/17 | 16.57 (n=34) | 3,634 (n=34) |
| gpt-6.2-astra | xhigh | 27 | 7/17 | 2/17 | 3/17 | 32.78 (n=34) | 3,589.5 (n=34) |
| gpt-6.1-terra | xhigh | 21 | 11/17 | 4/17 | 3/17 | 12.87 (n=34) | 3,407.5 (n=34) |
| gpt-6.2-sol | xhigh | 35 | 8/17 | 2/17 | 6/17 | 20.61 (n=34) | 3,815.5 (n=34) |
| gpt-6.2-astra | max | 37 | 8/17 | 2/17 | 3/17 | 73.32 (n=34) | 5,221.5 (n=34) |
| gpt-6.1-terra | max | 37 | 8/17 | 2/17 | 4/17 | 44.57 (n=34) | 4,643 (n=34) |
| gpt-6.2-sol | max | 33 | 8/17 | 2/17 | 5/17 | 39.12 (n=34) | 4,759.5 (n=34) |

Strict support means the cited source met the evidence rubric for a detected bug. A control is flagged if any finding was reported.

Astra 6.2 high lacks a token total for lost-update-clean. Its median is 3,480 reported tokens (n=33). Medians use known first-attempt measurements on the shared revisions. Terra’s none is Pi off. One run per revision does not establish a general ranking.

On the historical shallow-Git regression, 0/16 settings got detection credit. On the fixed revision, 15/16 flagged something; the finding need not have concerned the original bug.

Luna 6.2 was requested but unavailable on the Codex account used for this benchmark on December 2, 2026. It has no scores or timings.

Snapshot data: [Astra and Terra](evals/benchmark/results.json) · [Sol 6.2](evals/benchmark/sol-6.2/results.json) · [Scoring method](https://hamadtheironside.github.io/code-crawler/docs/guides/benchmark/) · [Replay commands](https://github.com/HamadTheIronside/code-crawler/blob/2430e2b827d474066fd1d5afa26de89eb20d6129/evals/benchmark/report.md).

**Separate suites**

- [Commit histories](https://hamadtheironside.github.io/code-crawler/docs/guides/benchmark/#lifecycle-eight-repository-histories): 8 scenarios × 16 settings. The model-backed lifecycle experiment observed 128/128 first-attempt histories: 39 passed, 67 failed and 22 had incomplete evidence.
- [No AI Slop](https://github.com/HamadTheIronside/code-crawler/blob/68ea3a9e7c865bd41881107c25e9adbec9488e3a/evals/no-ai-slop/README.md): 13 writing-skill cases × 16 settings = 208 candidate attempts. The baseline lacked the skill and ran no inference, so baseline writing quality was unmeasured.
<!-- /snapshot-matrix -->

[Build the website](site/README.md) · [Apache License 2.0](LICENSE)
