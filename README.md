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

**Terra 6.1 at xhigh found the most bugs: 11/17.** Terra’s xhigh setting earned strict source support on 4 detections and flagged 3/17 clean controls. At low it found 10/17 (3 strict) and flagged 1/17 controls. From low to xhigh, median time rose from 8.22 to 12.87 seconds; median reported tokens rose from 3,266 to 3,407.5.

Strict support means the cited source met the evidence rubric for a detected bug. A control is flagged if any finding was reported.

Read the rows within each effort to compare **Astra 6.2, Terra 6.1 and Sol 6.2**. Only Terra measured `none` (Pi `off`).

```mermaid
---
config:
  xyChart:
    width: 410
    height: 548
    showDataLabel: true
---
xychart-beta horizontal
    title "Bugs found by setting"
    x-axis ["none · Terra", "low · Astra", "low · Terra", "low · Sol", "medium · Astra", "medium · Terra", "medium · Sol", "high · Astra", "high · Terra", "high · Sol", "xhigh · Astra", "xhigh · Terra", "xhigh · Sol", "max · Astra", "max · Terra", "max · Sol"]
    y-axis "Bugs found (of 17)" 0 --> 17
    bar [9, 6, 10, 10, 6, 9, 7, 7, 9, 8, 7, 11, 8, 8, 8, 8]
```

```mermaid
---
config:
  xyChart:
    width: 410
    height: 548
    showDataLabel: true
---
xychart-beta horizontal
    title "Time per inspection"
    x-axis ["none · Terra", "low · Astra", "low · Terra", "low · Sol", "medium · Astra", "medium · Terra", "medium · Sol", "high · Astra", "high · Terra", "high · Sol", "xhigh · Astra", "xhigh · Terra", "xhigh · Sol", "max · Astra", "max · Terra", "max · Sol"]
    y-axis "Median seconds" 0 --> 75
    bar [9.22, 21.24, 8.22, 11.91, 20.06, 10.35, 13.45, 22.08, 10.65, 16.57, 32.78, 12.87, 20.61, 73.32, 44.57, 39.12]
```

### Exact results for all 16 settings

| Model | Effort | Found / bugs | Strict / bugs | Flagged / controls | Median seconds | Median reported tokens |
| --- | --- | --- | --- | --- | --- | --- |
| gpt-6.1-terra | none | 9/17 | 3/17 | 4/17 | 9.22 (n=34) | 3,300.5 (n=34) |
| gpt-6.2-astra | low | 6/17 | 1/17 | 4/17 | 21.24 (n=34) | 3,362 (n=34) |
| gpt-6.1-terra | low | 10/17 | 3/17 | 1/17 | 8.22 (n=34) | 3,266 (n=34) |
| gpt-6.2-sol | low | 10/17 | 3/17 | 4/17 | 11.91 (n=34) | 3,407 (n=34) |
| gpt-6.2-astra | medium | 6/17 | 2/17 | 2/17 | 20.06 (n=34) | 3,364.5 (n=34) |
| gpt-6.1-terra | medium | 9/17 | 3/17 | 2/17 | 10.35 (n=34) | 3,273 (n=34) |
| gpt-6.2-sol | medium | 7/17 | 1/17 | 4/17 | 13.45 (n=34) | 3,514.5 (n=34) |
| gpt-6.2-astra | high | 7/17 | 2/17 | 2/17 | 22.08 (n=34) | 3,480 (n=33) |
| gpt-6.1-terra | high | 9/17 | 3/17 | 3/17 | 10.65 (n=34) | 3,329 (n=34) |
| gpt-6.2-sol | high | 8/17 | 2/17 | 4/17 | 16.57 (n=34) | 3,634 (n=34) |
| gpt-6.2-astra | xhigh | 7/17 | 2/17 | 3/17 | 32.78 (n=34) | 3,589.5 (n=34) |
| gpt-6.1-terra | xhigh | 11/17 | 4/17 | 3/17 | 12.87 (n=34) | 3,407.5 (n=34) |
| gpt-6.2-sol | xhigh | 8/17 | 2/17 | 6/17 | 20.61 (n=34) | 3,815.5 (n=34) |
| gpt-6.2-astra | max | 8/17 | 2/17 | 3/17 | 73.32 (n=34) | 5,221.5 (n=34) |
| gpt-6.1-terra | max | 8/17 | 2/17 | 4/17 | 44.57 (n=34) | 4,643 (n=34) |
| gpt-6.2-sol | max | 8/17 | 2/17 | 5/17 | 39.12 (n=34) | 4,759.5 (n=34) |

Astra 6.2 high lacks a token total for lost-update-clean. Its median is 3,480 reported tokens (n=33). Medians use known first-attempt measurements on the shared revisions. Terra’s none is Pi off. One run per revision does not establish a general ranking.

On the historical shallow-Git regression, 0/16 settings got detection credit. On the fixed revision, 15/16 flagged something; the finding need not have concerned the original bug.

Luna 6.2 was requested but unavailable on the Codex account used for this benchmark on December 2, 2026. It has no scores or timings.

[Per-case evidence and scoring method](https://hamadtheironside.github.io/code-crawler/docs/guides/benchmark/) · [Frozen exports and replay commands](https://github.com/HamadTheIronside/code-crawler/blob/2430e2b827d474066fd1d5afa26de89eb20d6129/evals/benchmark/report.md).

**Separate suites**

- [Commit histories](https://hamadtheironside.github.io/code-crawler/docs/guides/benchmark/#lifecycle-eight-repository-histories): 8 scenarios × 16 settings. The model-backed lifecycle experiment observed 128/128 first-attempt histories: 39 passed, 67 failed and 22 had incomplete evidence.
- [No AI Slop](https://github.com/HamadTheIronside/code-crawler/blob/68ea3a9e7c865bd41881107c25e9adbec9488e3a/evals/no-ai-slop/README.md): 13 writing-skill cases × 16 settings = 208 candidate attempts. The baseline lacked the skill and ran no inference, so baseline writing quality was unmeasured.
<!-- /snapshot-matrix -->

[Build the website](site/README.md) · [Apache License 2.0](LICENSE)
