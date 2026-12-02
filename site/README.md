# Project site

Astro renders the [landing page](src/pages/index.astro) and Starlight renders
the [Markdown guides](src/content/docs/docs/README.md), navigation and Pagefind
index. The build is independent of the crawler's npm workspaces.

From the project root, using Node 24.15+ (24.x) or 26+:

```sh
npm ci --prefix site
npm run build --prefix site
npm run preview --prefix site
```

Open `http://127.0.0.1:4321/code-crawler/`. Direct links under `/code-crawler/docs/`
work against the files in `site/dist` without server rewrites. Test search
against the production preview; the index is generated at build time.
From `site/`, `npx astro preview stop` stops the preview server.

The README and landing page share a snapshot chart sourced from
`evals/benchmark/results.json` and its `sol-6.2/` replacement export under
the same directory. The original Sol 6.1 receipts remain superseded; only
Astra, Terra and the verified Sol 6.2 cohort can enter the active chart.
The guide also reads public capability and
lifecycle projections. The generator needs no model access. When the matrix
owner provides a reviewed export, run `node site/scripts/profile-chart.mjs`,
then `node site/scripts/profile-chart.mjs --check` before building. With no
export, the site states that no reviewed scores are available.
`node --test site/scripts/profile-contract.test.mjs` exercises the real
exporter and site reader with temporary test receipts; run it with root
dependencies installed. It never writes measurements into the public inputs.

The older deterministic check chart is separate. To verify its v4 source
data and generated caption, run `node site/scripts/charge-study.mjs --check`
from a Git checkout with the crawler dependencies and the `d3242d9` commit.

The manual [Publish project site](../.github/workflows/pages.yml) workflow
uses **Settings → Pages → Source: GitHub Actions**. It builds with the base
URL reported by Pages and deploys only `site/dist`. Rebuild after changes to
the public assets or guides, and dispatch the workflow to publish an update.
