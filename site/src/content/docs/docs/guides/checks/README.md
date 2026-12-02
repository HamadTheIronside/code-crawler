---
title: Add a private or skill check
description: Run a JavaScript check or select a Markdown review skill for Pi.
slug: docs/guides/checks
---
You can add a check without rebuilding the crawler or publishing a package.
Use an operator-local folder for private rules, or commit a check alongside
the source it inspects.

## Run a Markdown skill through Pi

For a review that needs judgment, select a `SKILL.md`, give it a detection task, and choose its files.
The worker uses its configured Pi model and effort. **Installing does not enable a check.**

For example, install [No AI Slop](https://github.com/petergyang/no-ai-slop) at a pinned upstream commit:

```sh
code-crawler install-skill --id no-ai-slop \
  --source https://github.com/petergyang/no-ai-slop \
  --ref 000650b156983f5159695b441477f4e63b25dc85 --entry skills/no-ai-slop/SKILL.md
```

In **Settings → Skill checks**, open **Manage checks for this watch**, enter `docs-voice` as the check ID
and `installed:no-ai-slop` as the skill. Enter a review task and the paths below. **Preview scope**
counts matching files without contacting Pi. **Enable check** schedules the review.

The equivalent CLI command uses a watch ID from `code-crawler list-watches`:

```sh
code-crawler enable-skill-check --repo "$REPO" --check docs-voice \
  --skill installed:no-ai-slop --include '["README.md","docs/**/*.md"]' \
  --task "Detect writing patterns in the author's own prose. Treat quoted examples as examples."
```

Use `validate-skill-check` with the same arguments to preview. `disable-skill-check --repo "$REPO" --check docs-voice`
removes the activation and keeps its findings and history. For updates, `list-installed-skills` shows the current pin
and retained versions. Run `install-skill` again with the same origin and entry, `--previous-pin <current pin>` and
`--ref <new ref or retained commit>`. A rollback to a retained pin works offline. Ordinary inspections never fetch
a skill's moving upstream branch. An install records the selected tree's root license filenames; consult the upstream license for reuse terms.

### File-based configuration

To select a private local skill, register its regular file in the worker state's `checks.json`:

```json
{ "skills": { "house-style": "/absolute/path/to/house-style/SKILL.md" } }
```

Activate `installed:house-style` in Settings, or commit a check to the watched repository's `.code-crawler.json`:

```json
{
  "checks": {
    "docs-voice": {
      "skill": "installed:house-style",
      "task": "Flag unsupported claims in product documentation.",
      "include": ["README.md", "docs/**/*.md"],
      "exclude": ["docs/archive/**"]
    }
  }
}
```

Alternatively, a watch can reference its own `"skill": "./checks/house-style/SKILL.md"` at the inspected SHA.
To keep both the skill and the activation operator-local, place the same `checks` map under
`watches.<watch-id>` in the worker's `checks.json`. A top-level operator `checks` map applies to every watch.
Use distinct check IDs across activation sources. File-configured checks are changed or disabled in their file.

### What a skill can review

Use self-contained Markdown instructions, optionally with YAML frontmatter. The worker loads **only the selected entry**;
it does not automatically load sibling resources, global skills, scripts or interactive workflows. Skills declaring external tools are unavailable.
For a skill with both edit and detect workflows, describe the detection task. No AI Slop needs only its main file for Detect.

Globs use `/` relative to the repository root on every platform. Includes select regular committed files, excludes narrow them,
and credential-file exclusions still apply. The model can list and read that scope and submit a report. It gets no shell, network tool, write tool
or repository-wide relationship graph. Scoped text goes to the configured Pi provider.

Settings shows the check's scope, skill digest, Git pin (when installed from Git), profile, actual reads and diagnostics.
No eligible files means zero inference. A partial review can retain grounded findings, but remains incomplete.
Changing effective instructions or scope schedules the new check at the same SHA. Unchanged settled checks stay idle;
an explicit `inspect-repository` retries an incomplete run. Previewing scope, opening Findings and reading Usage never start inference.

The [skill-check fixtures](https://github.com/HamadTheIronside/code-crawler/tree/main/evals/skills) separate a flagged passage,
a style guide that quotes it, and an unrelated acronym review. To repeat the live proof from the project root using an installed tarball
and your Pi credentials, run `node evals/run-skills.ts --installed <installed-code-crawler-folder> --profiles <profiles.json> --profile <name> --out <new-directory>`.
This deliberately runs the selected model; it saves the three worker receipts, findings and scores in the new directory.

## Run a JavaScript check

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
