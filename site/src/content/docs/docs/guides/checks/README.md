---
title: Add a private check
description: Run a v1 JavaScript check from a local folder or a watched repository.
slug: docs/guides/checks
---
You can add a check without rebuilding the crawler or publishing a package.
Use an operator-local folder for private rules, or commit a check alongside
the source it inspects.

## Choose where it runs

For an **operator-local check**, put the following in `checks.json` in the
worker state directory (`~/.code-crawler` by default):

```json
{ "checks": { "my-check": "/absolute/path/to/my-check" } }
```

For a **repository check**, put the configuration in `.code-crawler.json` at
the root of the watched repository and commit that file and the check:

```json
{ "checks": { "my-check": "./checks/my-check" } }
```

A repository may refer to a check installed by the operator with
`"my-check": "installed:my-check"` instead of a committed folder.

## Write the entry point

The check folder needs an `index.mjs` that default-exports a v1 `Check`.
This minimal check reads a particular committed file and records coverage
without alleging a problem:

```js
export default {
  apiVersion: 1,
  id: 'my-check',
  version: '1',
  triggers: ['snapshot'],
  inspect(snapshot) {
    const path = 'pricing.ts';
    const examined = [];
    if (snapshot.files().includes(path)) {
      const source = snapshot.read(path);
      examined.push({ path, detail: `Read ${source.length} characters` });
    }
    return { status: 'completed', examined, diagnostics: [], findings: [] };
  }
};
```

These modules run in QuickJS. They can import relative JavaScript helpers
in the folder and access `snapshot.files()`, `snapshot.read(path)` and
`snapshot.revision`. Node APIs are not exposed. The configured ID must match
the exported ID, and the check must include the `snapshot` trigger.

## Inspect the result

After the next Git poll, expand the check in **Settings** to see its run,
examined files and diagnostics. Edits to imported helpers change the check
identity even at the same repository commit. An incompatible check is marked
incomplete; other checks can still finish.

When reporting a problem, include a stable key, summary, tags, structured
claim and evidence with the pinned revision, file path, one-based line range
and exact excerpt. See the [plugin API](https://github.com/HamadTheIronside/code-crawler/blob/main/packages/plugin-api/index.ts)
and the [working private-check example](https://github.com/HamadTheIronside/code-crawler/blob/main/tests/plugins.test.ts).
For contributed built-ins, start with a [labeled eval and a clean control](../evals/).

The optional Ratchet check is separate. When available on `PATH`, Ratchet
runs `lint --json` against committed instruction files in a disposable Git
root. W103/W105 stale references can produce findings; other diagnostics are
recorded separately. An unavailable executable leaves applicable work
incomplete. No setup, hooks or autofix are run.
