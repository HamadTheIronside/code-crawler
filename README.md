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
### Quadrant plot

Each setting inspected 17 seeded bugs and 17 matched clean revisions. Left is faster; higher means more bugs detected. Larger bubbles mean more findings reported.

```mermaid
---
config:
  quadrantChart:
    chartWidth: 49400
    chartHeight: 52800
    quadrantPadding: 5400
    titleFontSize: 1800
    titlePadding: 800
    xAxisLabelFontSize: 1500
    xAxisLabelPadding: 400
    yAxisLabelFontSize: 1500
    yAxisLabelPadding: 400
    pointLabelFontSize: 500
    pointTextPadding: 700
    quadrantInternalBorderStrokeWidth: 70
    quadrantExternalBorderStrokeWidth: 100
    xAxisPosition: bottom
---
quadrantChart
    title Speed and bug detection
    accTitle: Speed and bug detection by model and effort
    accDescr: Each circle is labeled with its model, version and effort. Left is faster, up means more of 17 bugs detected, and area shows accepted report count. Color identifies the model. Where names overlap, read the named settings and median seconds immediately below.
    x-axis Faster --> Slower
    y-axis Fewer bugs --> More bugs
    "Terra 6.1 · none": [0.12295225129333334, 0.5294117647058824] radius: 480, color: #C75B12
    "Astra 6.2 · low": [0.28313823003999994, 0.35294117647058826] radius: 480, color: #0072B2
    "Terra 6.1 · low": [0.10965415530666668, 0.5882352941176471] radius: 400, color: #C75B12
    "Sol 6.2 · low": [0.15873698751999998, 0.5882352941176471] radius: 490, color: #008466
    "Astra 6.2 · medium": [0.26746024328, 0.35294117647058826] radius: 469, color: #0072B2
    "Terra 6.1 · medium": [0.13795642503999997, 0.5294117647058824] radius: 412, color: #C75B12
    "Sol 6.2 · medium": [0.17930506471333335, 0.4117647058823529] radius: 520, color: #008466
    "Astra 6.2 · high": [0.29443892856000003, 0.4117647058823529] radius: 469, color: #0072B2
    "Terra 6.1 · high": [0.14193833026, 0.5294117647058824] radius: 447, color: #C75B12
    "Sol 6.2 · high": [0.22089191723333332, 0.47058823529411764] radius: 539, color: #008466
    "Astra 6.2 · xhigh": [0.43706188016666664, 0.4117647058823529] radius: 520, color: #0072B2
    "Terra 6.1 · xhigh": [0.17159717828, 0.6470588235294118] radius: 458, color: #C75B12
    "Sol 6.2 · xhigh": [0.2747541124133333, 0.47058823529411764] radius: 592, color: #008466
    "Astra 6.2 · max": [0.9776661442733333, 0.47058823529411764] radius: 608, color: #0072B2
    "Terra 6.1 · max": [0.5942112639, 0.47058823529411764] radius: 608, color: #C75B12
    "Sol 6.2 · max": [0.5215487085866666, 0.47058823529411764] radius: 574, color: #008466
```

<a name="exact-values"></a>

<details>
<summary>Exact results for all 16 settings</summary>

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

First attempts only. Reports include repeated findings. Strict detections require supporting source evidence; flagged controls are clean revisions with at least one report.

Astra 6.2 high did not report tokens for `lost-update-clean`. Luna 6.2 was unavailable on this Codex account.

</details>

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

Data: [Astra and Terra](evals/benchmark/results.json) · [Sol 6.2](evals/benchmark/sol-6.2/results.json) · [Scoring](https://hamadtheironside.github.io/code-crawler/docs/guides/benchmark/) · [Replay](https://github.com/HamadTheIronside/code-crawler/blob/2430e2b827d474066fd1d5afa26de89eb20d6129/evals/benchmark/report.md). Other evaluations: [Commit histories](https://hamadtheironside.github.io/code-crawler/docs/guides/benchmark/#lifecycle-eight-repository-histories) · [No AI Slop](https://github.com/HamadTheIronside/code-crawler/blob/68ea3a9e7c865bd41881107c25e9adbec9488e3a/evals/no-ai-slop/README.md).
<!-- /snapshot-matrix -->

[Build the website](site/README.md) · [Apache License 2.0](LICENSE)
