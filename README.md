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

17 distinct code bugs and 17 matched clean revisions: 34 inspections per setting. Across 16 measured settings, that gives 544 snapshot inspections. This preview compares first attempts with the same crawler and prompt.

**Left is faster; up finds more seeded bugs.** The axes run linearly from 0–75 seconds per inspection (median) and 0–17 seeded bugs detected. The center lines mark 37.5 seconds and 8.5 bugs, the midpoints of the scales. Bigger circles mean more accepted reports across the 34 first inspections, not necessarily more correct findings.

**Circle colors:** blue for Astra 6.2, orange for Terra 6.1, teal for Sol 6.2. Each circle also carries its model name and effort.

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
    pointLabelFontSize: 1675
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

**Where labels overlap:** Read each line below from fastest to slowest at the same detection count. The circles themselves also overlap among the three Terra settings at 9 hits and between the two Astra settings at 6 hits.

- **11/17:** Terra 6.1 · xhigh (12.87 s).
- **10/17:** Terra 6.1 · low (8.22 s); Sol 6.2 · low (11.91 s).
- **9/17:** Terra 6.1 · none (9.22 s); Terra 6.1 · medium (10.35 s); Terra 6.1 · high (10.65 s).
- **8/17:** Sol 6.2 · high (16.57 s); Sol 6.2 · xhigh (20.61 s); Sol 6.2 · max (39.12 s); Terra 6.1 · max (44.57 s); Astra 6.2 · max (73.32 s).
- **7/17:** Sol 6.2 · medium (13.45 s); Astra 6.2 · high (22.08 s); Astra 6.2 · xhigh (32.78 s).
- **6/17:** Astra 6.2 · medium (20.06 s); Astra 6.2 · low (21.24 s).

Only Terra measured `none` (Pi `off`). [See the report count for each setting](#exact-values). Mermaid draws integer radii, so the plot uses `round(100 × √reports)` in hundredth-size units.

### Exact values

**Read each row:** effort and model · seeded bugs detected out of 17 · median seconds per inspection. **Bar length:** accepted finding entries across the 34 inspections. A finding can recur on multiple revisions; the 413 entries are not 413 distinct bugs.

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
