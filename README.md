# ![Code Crawler](site/public/banner.svg)

Code Crawler watches committed TypeScript from a local worker and reports bugs
with revision-pinned evidence. Read findings in the browser or CLI; test
branches stay local.

[Project site](https://hamadtheironside.github.io/code-crawler/) ·
[Documentation](https://hamadtheironside.github.io/code-crawler/docs/) ·
[Read the guides in this checkout](site/src/content/docs/docs/README.md)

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
pairs. [Read the benchmark and per-case results](https://hamadtheironside.github.io/code-crawler/docs/guides/benchmark/).

<!-- snapshot-matrix -->
No reviewed snapshot measurements are included in this checkout. Capability probes are not case results.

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

**Separate lifecycle evidence:** The deterministic worker finished 8/8 scripted histories. 2 passed, 4 failed a lifecycle assertion, and 2 had incomplete evidence. [Read the lifecycle results](https://hamadtheironside.github.io/code-crawler/docs/guides/benchmark/#lifecycle-eight-repository-histories).
<!-- /snapshot-matrix -->

## Historical deterministic check comparison

![Grounded findings for two versions of the documented-charge check. Counts follow.](site/public/charge-comparison.svg)

<!-- charge-study -->
Grounded findings rose from 1/2 to 2/2 labeled bugs. Both versions returned no findings on 2/2 clean controls.
<!-- /charge-study -->
Historical deterministic checks on the same fixtures, rescored with v4;
[cases and methodology](site/src/content/docs/docs/guides/evals/README.md#matched-fixture-comparison).

[Build the website](site/README.md) · [Apache License 2.0](LICENSE)
