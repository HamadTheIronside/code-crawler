# code-crawler

Local, reporting-only exploration of committed TypeScript. Requires Node 24.15+ LTS (or 26+)
and Git. The first built-in check compares a documented numeric charge with the
function's return value and an independently written `node:test` contract. Its
coverage is deliberately specific; a completed run is not a clean bill of health
for the repository.

## Open the local app

From a checkout, build the browser app and start the worker:

```sh
npm ci
npm run build -w @code-crawler/web
node apps/cli/main.mjs start
```

Open the loopback `url` returned by `start` and choose **Watch a repository**.
The installed `code-crawler start` command serves the same app; the local tarball
includes the compiled worker, browser bundle and CLI. `status` prints the URL
again. Closing the browser leaves the worker running. Use `stop` to shut it down.

- **Findings** shows persisted reports. Search, filter by tag or status, or open
  a report for the cited lines at their original commit, tag edits, and any local
  regression-test evidence. Listing findings doesn't run checks.
- **Memory** shows one call graph across the repo's workspaces. The feature
  selector and list of observed calls reach the same evidence as the graph.
- **Settings** shows check diagnostics, the configured Pi model, watched branch,
  polling times, and editable Git and release intervals.

## Reproduce the discovery eval

```sh
npm ci
npm run typecheck
npm test
npm run eval -- --out .local/current.jsonl
npm run compare -- evals/history/red.jsonl evals/history/green.jsonl
```

The fixture contract tests run locally in network-isolated Linux user
namespaces (`unshare -Urn`). If that setup fails, the trial is incomplete.
The worker receives a repository registration and check request over loopback.
The scorer fetches the persisted check run and findings using their API routes.
Each trial has a new SQLite database and a new single-root Git repository; only
the regular blobs of that commit are available to the check. It uses the actual
TypeScript parser and symbol resolver and has no model, shell, or filesystem
tool. No test-generated answer is passed to the check.

`evals/history/initial.jsonl` records the first inspection: the original policy
case was **already a grounded hit** and the comment-only correction was quiet.
`red.jsonl` adds the named-constant case. Version 1.0.0 examined `handling`
but could not establish the numeric return of `HANDLING_CENTS`. Version 1.1.0
resolved that binding, cited the definition, and found the stale policy.
`green.jsonl` and `red-to-green.json` record the result: one gained grounded
hit, no lost hit, both clean controls quiet. These are deterministic check
results, not Pi quality measurements. UUIDs and test durations vary on replay.

`evals/history/discovery.jsonl` extends the trial to eight cases. The
obsolete-code check reports a compiler-confirmed unused private helper but
leaves the dynamically dispatched `GET` route alone. The return-contract check
finds a missing property in an unchanged caller. `node --test
tests/regression.test.ts` runs the same return-type assertion on independent
bad and good trees (`undefined` vs. `number`) and verifies the recovered local
branch tip and test-only diff. Only a matching assertion failure counts as
confirmed. Look in the finding's `testEvidence` for the base, tip, command,
expected and actual values, output and diff.

To execute the original miss without altering the working checkout:

```sh
git worktree add --detach ../code-crawler-red 10cc3f5
(cd ../code-crawler-red && npm ci && npm run eval -- --phase replay-red)
```

That final command **should exit 1**, naming `stale-handling-policy`. A green
eval exits 0. Compare independent observations using the two JSONL paths;
changed labels/revisions and incomplete trials do not count as gains.

## Add a case

Copy an `evals/cases/<id>/` directory. Put only investigator-visible inputs
in `snapshot/`. Keep label version, check identity, normal test paths, expected
structured claims and unique source anchors in `case.json`. The scorer judges
the allegation and subject independently of summary wording; it checks each
cited span against the actual pinned source. Use `labeling: "partial"` for
review queues with unknown extra findings. Git fixtures may not contain links
or `.git`. Test programs are trusted operator code.

Run private cases with `npm run eval -- --cases /path/to/cases --out .local/private.jsonl`.
History contains source text and diagnostics; only synthetic observations belong
in the versioned `evals/history/` directory. No model calls are made.

## Local worker

`npm run worker` runs the worker in the foreground at `127.0.0.1:43127`. The default state
directory is `~/.code-crawler`; override it with `CRAWLER_STATE`. Register a
local Git directory with `register-repository --directory /absolute/path` or a
remote with `watch-repository --source URL`. The watcher reads the advertised
default branch into a private bare repository and retains each inspected commit.
`list-watches` shows the current revision, runs and last/next Git poll in Unix
milliseconds. A catch-up describes the head reached, not every intervening commit.
The eval uses the same registration and inspection path on an ephemeral port.

The local CLI (`node apps/cli/main.mjs` in the checkout, `code-crawler` in a
packed installation) has `start`, `status`, and `stop` process controls. `start`
detaches and returns the owning PID. On Linux, `startup-unit` emits a systemd
user unit with the current installation, state, port, and executable search
path. On macOS it emits a LaunchAgent plist; on Windows it emits a current-user
Task Scheduler logon task. It does not activate the service. Linux user-manager
startup and shutdown were exercised with a disposable runtime unit; the other
definitions were parsed as XML on Linux, but have not been run on their platforms.
When set, the user startup definition preserves `PI_CODING_AGENT_DIR`; model
selection and credentials are still read by Pi at runtime.

Use `list-issues --repo ID` for persistent issues across runs; `list-findings
--run ID` returns the immutable inspection. `edit-tag` changes one finding's
tags. `get-source` names the repository, path and revision explicitly. The
lifecycle proof (`node --test tests/lifecycle.test.ts`) moves two like-named
issues, retains manual edits, confirms a correction with fresh evidence, and
leaves removed evidence needing recheck. A late A result is still readable
after B completes but cannot replace B's current findings or map.
`select-repository --repo ID` sets a persistent default for CLI queries. An
explicit `--repo` always wins, and mutations continue to name their repository.
`get-changes --since CURSOR` waits for a new worker change cursor or returns
the current one when the long poll expires.

## Contract and clients

`packages/protocol/openapi.yaml` defines the shipped operations. `npm run
generate` builds the [Orval fetch client](https://orval.dev/docs/guides/fetch);
`npm run check:generated` checks it for drift. `node apps/cli/main.mjs --help`
derives its commands from that same file without starting the worker.
[Restish](https://rest.sh/docs/reference/openapi-cli-integration/) v2.3.0
successfully discovered the first seven operations from the shipped file.
The packaged CLI reads it directly with Node, avoiding a second platform
binary and a separate registration/spec cache.

```sh
npx playwright install firefox
npm run test:contract
npm run test:design
npm run test:web
```

The proof installs the local tarball in a fresh directory, checks installed
help, seeds differently tagged findings through a check, and compares actual
keys returned by the CLI and the generated client in Firefox. It also checks
HTTP 400 for invalid intervals, simultaneous edits to different intervals and
persisted values in both clients after restart. The seed belongs to this
protocol test only; discovery scores use the built-in check.

The web proof adds a watched repo from the empty app, switches repositories
with a tag edit and a query in flight, reads the saved tag after restart, and
opens historical source after a rename. Firefox exercises the operator screens
at 360px and 1280px. Screenshots are written to `.local/design/`.

### Clean-install and unattended checks

On Linux, an unprivileged user in a fresh Debian 12.15 container with Node
24.23.0 installed the packed tarball. With no browser open, two starts
returned one worker; it found the stale fee comment, observed its correction
on the next Git poll, and restored the same issue after stop/start. The
container had only the package and the fixture mounted read-only. A separate
Linux user-session proof activated the packed worker via systemd.

To repeat the service-manager proof in a logged-in user session, set
`CRAWLER_TEST_NATIVE_STARTUP=1` and run `npm run test:contract` after installing
Firefox as above. The proof registers a uniquely named temporary systemd unit,
LaunchAgent, or Task Scheduler task, reads findings from the worker started by
that manager, stops it, and removes the definition. It uses isolated crawler
and Pi state. **macOS and Windows clean-install and startup are still unverified.**

## What the monitors have demonstrated

- Git polls default to 300 seconds; package metadata polls default to 3,600.
  `update-settings` changes either without replacing the other. The Git proof
  covers a same-SHA branch rename, a divergent replacement tree, a failed and
  a credentialed repo on the same worker, and retry at an unchanged SHA.
- `tests/releases.test.ts` runs two disposable registries. A new `1.0.1`
  publication with `latest` still at `2.0.0` produced one package finding with
  two workspace resolutions/use sites. The next unchanged poll reused the run.
  A subsequent tag-only move had no new published version. The failing private
  scope contacted only its own registry. When available, the worker reads
  versioned sections of the publisher's CHANGELOG from its integrity-checked
  same-registry tarball without installing it. The fixture's release added
  `openAsync()` while retaining `open()`. Findings carry the publisher's text,
  archive link, range applicability and local import sites. Missing notes do
  not establish that an API changed.
- The worker passes Pi's `ModelRuntime` to Pi Durable 1.7.0. Investigations use
  a per-input SQLite transcript and only `list_sources`, `relationships` and `read_source`.
  Source read through these tools can reach the **configured model provider**.
  With no Pi default model the check is incomplete; the other checks still run.
  `tests/pi.test.ts` uses a disposable Pi configuration and a counted loopback
  HTTP transport. Two requests on registration, two on a commit, none on
  replay of the saved answer, and none over three hours of simulated idle
  polls. The scripted replies prove workflow behavior only.

`get-memory --repo ID` reads the map. The initial static index covers named
top-level TypeScript function bodies. It stores source nodes, observed call
edges, unresolved calls, source-derived summaries and optional Pi interpretations
as distinct data. A change to a callee invalidates dependent explanations,
including callers in unchanged files. Evidence links carry their own revisions.
`tests/memory.test.ts` exercises that transition across workspaces while an
unrelated feature stays unaffected and a local test-only branch stays out.

Codebase Memory MCP 0.12.1 indexed the positive fixture (7 nodes, 9 edges) in
a disposable cache. Its CLI participates in the account's coordination daemon.
The built-in map uses the TypeScript compiler against committed blobs instead:
it can index without registering a watcher or changing an existing CBM session.
The cross-workspace proof also passed with an isolated CBM daemon already active.

On the shallow `gvergnaud/ts-pattern` v5.9.0 checkout
(`0e15315eafbbb813a91bad34496418846981c1b1`), the static map indexed 28
functions, 12 call edges and 22 gaps. The unused-private-function check
examined 76 files and emitted no findings; the repo has no exhaustive labels.
[OCR's delegated preview](https://github.com/alibaba/open-code-review/blob/main/pages/src/content/docs/en/integrations/delegate.md)
selects changes relative to the merge base. A rewritten branch may abandon a
change absent from that range, so the worker compares the previously observed
tree to the new head and rechecks the committed source, including unchanged callers.

## Additional checks

Put `{"checks":{"my-check":"/absolute/path/to/folder"}}` in the worker's
`checks.json`, or `{"checks":{"my-check":"./checks/my-check"}}` in the
repository's committed `.code-crawler.json`. A repo may also refer to the
operator's `installed:my-check`. The folder's `index.mjs` default-exports a
v1 `Check` as defined in `packages/plugin-api/index.ts`; relative ES module
imports work. These JavaScript checks run in QuickJS with committed
`snapshot.files()`, `snapshot.read(path)` and `snapshot.revision`. Node APIs
are not exposed to these modules. Check identity includes the folder's JS
content, so editing just an imported helper wakes that check at the same SHA.
`tests/plugins.test.ts` exercises both loading paths and the incompatible API
case; `npm run test:contract` exercises helper replacement in a packed install.

If installed on `PATH`, Ratchet runs `lint --json` against committed files in
a disposable Git root. W103/W105 stale references produce findings; unchecked
claims and other diagnostics are recorded separately. Missing Ratchet leaves
applicable work incomplete. With Ratchet 0.1.2, `node --test
tests/ratchet.proof.ts` demonstrates a removed root script invalidating an
unchanged instruction. A root/workspace script-name collision can mask the
workspace error in this version. No setup, hooks, or autofix are run.
