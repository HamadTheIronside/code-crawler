# Finding Markdown delivery evidence

The [frozen cases, inventory and commands](README.md) at `90808b8f8a1a3bfd39cdb721d57e85157b174e2c` measured product `e8305f6fa5bdec38ab6071926298c632dbd96be4` before any product edits. The identical scorer measured product `72c7a26f563a3d1092f9168fa90ef7ad94e5315a` after implementation. Node 24.22.2, Firefox 159.0; fresh isolated SQLite store each time.

| Matched case | Count | Before | After |
|---|---:|---|---|
| One genuine saved finding per approved setting | 16 | No operation or copy action | 16 CLI/HTTP/Firefox handoffs |
| Distinct clean receipt per setting | 16 | Existing empty lists; no export operation | 16 empty lists, foreign issue IDs return 404 |
| Corrected record and legacy record (shared) | 2 | No operation or copy action | 2 CLI/HTTP/Firefox handoffs |
| Existing `list-issues` and `list-findings` controls | 34 | 34 passed | 34 passed |

[Matched observations](matched.jsonl) include each historical profile, input receipt hash, runtime-confirmed outbound effort, reported token totals and elapsed times, with the old/new control outcome, operation status and timing. `origin: null` denotes a shared synthetic case. `quality: null` is absent, not a scored failure. These were **deterministic replays**: no new model requests, tokens or inference cost. The historical Pi turns did not echo a response-model ID; historical cost is unknown. The source-attributed receipts and full observed CLI/HTTP/browser outputs stay private. All 32 input hashes and run IDs are distinct. No Luna or substituted setting.

The frozen preflight initially compared Terra `off` against the outbound spelling `none`; it stopped while copying inputs, before measuring a product. The frozen manifest retains both values. Both measured builds completed the matched replay on their first attempt.

### Integrity and reproduction

| Artifact | SHA-256 |
|---|---|
| Frozen `replay.mjs` | `c119f4f6bdaedf5604c6027a8b916ee68b7d2095ad280f4437d2055762ee7cd0` |
| Private input manifest | `15f37fdce16bfd3c81b55dd066f978e74030a2da332ff46c0bca88499ea94292` |
| Private before `results.json` | `2a9589830b6aaf632feb8b357944101057027643dff778059acc018441051d34` |
| Private after `results.json` | `31cc57191eb351fa38078b34ad1235d26fda7786ed4ef8315f9fdba64dfc6ce6` |
| Packed product tarball (private staging) | `a125639860f5ea03ccc6257377af99812bdfa111f84312cf3c56ffce5c426e54` |

Use the commands in [README.md](README.md) to replay. To regenerate the safe result file:

```sh
node evals/finding-markdown/summarize.mjs "$PRIVATE_INPUTS" "$PRIVATE_BEFORE" "$PRIVATE_AFTER" > matched.jsonl
```

### Test-first receipts

| Command | Observed RED before the slice | GREEN |
|---|---|---|
| `node --test tests/finding-markdown.test.ts` | Existing corrected issue returned HTTP 404 rather than 200 | `b0471a7`: 200, original and correction commits, immutable line ranges, secret and sibling exclusions |
| `npm run test:contract` | Fresh installed `code-crawler`: unknown operation `get-finding-markdown` | `a212076`: installed CLI uses the selected repo; output matches the API |
| `node --test --test-name-pattern='copy one finding' tests/web.proof.ts` | Expanded real finding had zero Copy Markdown buttons | `e034f3a`: keyboard copy/paste, permission rejection, genuine insecure-context fallback |
| Formatter test above and Firefox `--test-name-pattern='copy one finding\|incomplete saved'` | Unlinked SHA with missing citations; old incomplete record could not open; selection showed the end of the document | `72c7a26`: commit-only links, safe legacy detail and selected preview at the claim. First scroll adjustment still showed the end; backward selection passed. |

Build the web bundle with `npm run build -w @code-crawler/web` before the Firefox commands. Full verification: 89 unit tests, 4 Firefox product tests, generated contract check, TypeScript, and fresh-package contract proof passed. Native OS user-service installation is opt-in and was skipped.

The private installed-package smoke exercised the packed CLI, compiled worker and bundled Findings page with only a local fixture. Firefox at 1280 and 360 pixels produced the same 532-byte Markdown; the UI sent only local GET requests. Its first mobile smoke used an exact label-text locator that timed out after the desktop pass; a fresh store and the accessible textbox role verified both sizes without changing the product. The separate insecure-origin proof used a read-only HTTP preview route without opening a LAN listener. Screenshots, logs and stores stay private.

### Sharing boundary

The formatter selects the claim, relative subject, citations, inspection commit, status and recorded correction. It omits arbitrary plugin fields, test logs, config, other findings and local watch paths. It builds links for recognized GitHub, GitLab and Bitbucket watch URLs without querying any remote. Its credential and path redaction is a **filter**, not a guarantee that arbitrary claims or private source excerpts are safe to publish. The operator decides what to share; nothing is posted.
