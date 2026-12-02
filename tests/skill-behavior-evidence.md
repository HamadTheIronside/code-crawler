# PR #1: skill-check behavior evidence

These are shared, deterministic product checks. The scripted Pi transport is a
loopback test server. No Codex profile ran and no writing-quality score is implied.

**Revisions.** Pre-feature worker `7122f005cfbb8660b632200410578b31204bde72`
is the parent of the first feature commit `e304fb419baf748c4b799b7f29c7d5b29106ed1e`.
The candidate was PR head `d138d702ab149c613aa60bd41f9fa0c9e31bebd6`.
The root `AGENTS.md` feature policy was added separately on local main in
`7c3b24b4dfff45d56368e7966433df8c335f1a24`, after both product commits.

### What happened when

- **Original observations, as reported by the implementer:** Before production
  edits, a real worker accepted a repository with a committed skill declaration
  (subject `a40f9c78121e2a688d38107323183c3f611d20f2`). It saved an incomplete
  run, “Configured check folder or module unavailable”, with no findings. The
  three smoke labels preceded implementation. The later packed Firefox proof
  failed to locate the include textarea before its label was connected; the
  corrected proof passed. A live acronym smoke found DPM with an extra
  whole-document citation before a prompt change improved the final span. These
  observations do not establish an original automated red for every slice, or
  a pre-implementation all-profile quality baseline.
- **Retrospective replay (2026-12-02 UTC):** At 14:15:02 the unchanged base
  registered the fixture and saved a real run, but `skill-configuration.test.ts`
  expected `completed` for a valid committed skill with empty scope and observed
  `incomplete: Configured check folder or module unavailable` (exit 1).
  At 14:16:55 `skills.test.ts` reached `POST /v1/skills` and observed `404
  Unknown operation` instead of `200` (exit 1). The old worker cannot exercise
  the later activation, citation or rollback assertions. The unchanged private
  JS control passed on the base. On the candidate both failing behaviors passed
  with **the same tests**; all five focused tests passed at 14:17:52. The two packed
  Firefox/Linux native tests passed at 14:13:18. Typecheck passed.
- **No new production code** was written for this proof. The added tests are
  retrospective regression coverage, not new product red→green development.

### Feature claims and controls

| What the contributor or operator can observe | Executable evidence in `tests/` |
| --- | --- |
| A committed declaration loads the selected bytes at the watched SHA, not a dirty worktree edit. Two different skills retain their own task/scope/digest; both empty scopes make zero requests. A tool-dependent entry stays incomplete. | `skill-configuration.test.ts:10–74` |
| An operator-local skill is watch-specific; changing its file changes its version; conflicting declarations and a symlink entry are unavailable. | `skills.test.ts:28–50` |
| Installing alone does not activate. Git HEAD movement does not change the pin. Explicit update changes the active instructions and records root license names; a stale previous pin is rejected. Restore with upstream **unavailable** reuses the original run; disabling keeps its findings. Task-only and scope-only changes select new versions at the same SHA. | `skills.test.ts:119–132,176–206` |
| Preview counts two files without inference. Only the scoped files are listed; an excluded read returns no source. A partial read is incomplete **and** retains the exact single citation (SHA, path, inclusive range and excerpt); the complete retry accounts for both files. | `skills.test.ts:72–82,126–158,207–210` |
| Passage identity survives a line move or different proposed key; repeated passages remain distinct. Concurrent retries share an attempt; separate check IDs do not. Idle polling and durable replay add no transport work. The configured per-model effort reaches the loopback transport and settings stay unchanged. | `skills.test.ts:14–25,147–175,209–214` |
| Packed CLI installs, previews, enables and lists. Firefox displays the saved receipt, updates/restores the pin, previews scope, enables/edits/disables a check; CLI reads back browser mutations. The original CLI activation survives restart. | `contract.proof.ts:165–219,223–255` |
| Existing operator-local and repository JS checks still run with built-ins; changing an imported helper at the same SHA updates only its check, and an incompatible check stays isolated. | Unchanged `plugins.test.ts:10–55` on **both** builds; packed installation `contract.proof.ts:119–151` |

The loopback result proves the worker preserved a supplied exact span, not that
a live model will choose it. The original three-case smoke exercised an unrelated
acronym skill without product changes; its opt-in driver is `evals/run-skills.ts`.
This replay did not test non-Linux native startup or a remote Git host; the Git
upstream here was local. It did not measure any model's writing judgments.
Those belong to the separate matched live evaluation; CI, tool receipts and the
smoke cannot replace it.

### Replay

Node 24.22.2, Git 2.43.0, Firefox 159 on Linux. Start in the checkout containing
this evidence. Use fresh directories; only tests and the acronym input are
overlaid. No production files or credentials are copied.

```sh
proof=$(git rev-parse HEAD)
dir=$(mktemp -d)
git worktree add --detach "$dir/base" 7122f005cfbb8660b632200410578b31204bde72
git worktree add --detach "$dir/candidate" d138d702ab149c613aa60bd41f9fa0c9e31bebd6
for side in base candidate; do
  git archive "$proof" tests/skill-configuration.test.ts tests/skills.test.ts evals/skills/acronym | tar -x -C "$dir/$side"
  (cd "$dir/$side" && npm ci)
done
git archive "$proof" tests/contract.proof.ts | tar -x -C "$dir/candidate"
export PI_OFFLINE=1
(cd "$dir/base" && node --test tests/skill-configuration.test.ts) # expected exit 1
(cd "$dir/base" && node --test --test-name-pattern='^pinned skill updates' tests/skills.test.ts) # expected exit 1
(cd "$dir/base" && node --test tests/plugins.test.ts)
(cd "$dir/candidate" && node --test tests/skill-configuration.test.ts tests/skills.test.ts tests/plugins.test.ts)
(cd "$dir/candidate" && npm run typecheck)
# With Playwright Firefox and an active Linux user systemd session:
(cd "$dir/candidate" && CRAWLER_TEST_NATIVE_STARTUP=1 npm run test:contract)
```
