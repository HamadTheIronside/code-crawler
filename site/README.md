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

The README and landing page share the historical check chart. To verify its
source data and generated captions, run `node site/scripts/charge-study.mjs
--check` from a checkout with the crawler dependencies installed.

The manual [Publish project site](../.github/workflows/pages.yml) workflow
uses **Settings → Pages → Source: GitHub Actions**. It builds with the base
URL reported by Pages and deploys only `site/dist`. Rebuild after changes to
the public assets or guides, and dispatch the workflow to publish an update.
