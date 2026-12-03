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

The README chart, landing page and guide use four reviewed public exports:
`evals/benchmark/{results,lifecycle}.json` and
`evals/benchmark/sol-6.2/{results,lifecycle}.json`. Keep **every original
profile**, including superseded Sol 6.1, in both root files, in pinned plan
order. The site verifies the original and replacement plans against
`sol-6.2/equivalence.json` and separates the superseded rows for display.

With none of the four exports, the site shows capability probes and
deterministic evidence only. A partial set blocks chart generation and the
site build. Stage the complete set from the runner after review, then run
`node site/scripts/profile-chart.mjs` and `node site/scripts/profile-chart.mjs
--check` before building. The generator needs no model access.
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

The homepage links the original `src/assets/finding.webp` fixture screenshot;
its adjacent `.webp.json` source record is emitted alongside the hashed image.
The compact and wide PNG fallbacks embed the source benchmark paths as PNG
text. The bundled chart libraries and Manrope font have notices in
[`public/licenses/`](public/licenses/).
