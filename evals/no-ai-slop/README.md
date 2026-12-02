# No AI Slop Detect: PR #1 evaluation

This is a **retrospective** evaluation of the existing [Pi-backed skill feature](https://github.com/HamadTheIronside/code-crawler/pull/1). The old worker had no Markdown skill-check capability. The purpose of running it was to measure what the operator actually got, not to manufacture a pre-feature writing-quality score.

| What is pinned | Value or evidence |
|---|---|
| Before / candidate | `7122f005cfbb8660b632200410578b31204bde72` / `d138d702ab149c613aa60bd41f9fa0c9e31bebd6` |
| Upstream skill | [`skills/no-ai-slop/SKILL.md` at `000650b`](https://github.com/petergyang/no-ai-slop/blob/000650b156983f5159695b441477f4e63b25dc85/skills/no-ai-slop/SKILL.md); SHA-256 `992b365f51a2f62cf4c1c5ed22049a9ee551dfea677550c1a72b371c0ceadd62` |
| Inputs | [Corpus, scope, task and labels](corpus.json), [scoring and ambiguity rules](rubric.md), [blind adjudicator instructions](judge.md) |
| Freeze | [Fixture SHAs, blob IDs in execution order, profiles, installed worker digests and runtime](freeze.json). Inputs committed as `a0728d9`. |
| Historical observations | [All 208 baseline cells and selection attestation](baseline.json); recorded in `0e3b9bd` before any counted candidate call |
| Candidate observations | [Per-setting totals and all 208 first attempts](candidate.json), including examined files, observed routes, timing, tokens, verdicts and cited line ranges |
| Other PR requirements | [Deterministic capability tests, historical controls and test chronology](../../tests/skill-behavior-evidence.md); [development policy](../../AGENTS.md) |

### Results

The base saved **208 incomplete runs**: installing a skill returned HTTP 404, and the declared check was unavailable. No investigation started. **Baseline writing quality and quality improvement are unmeasured** for every setting.

On the candidate, the 16 settings each saw six positives, six clean controls and one empty-scope repository. Of 96 positive trials, **94 had an adjudicated detection with exact evidence**. The other two produced findings but received no admissible blind verdict. There were **no confirmed detection or citation misses** among the 94 adjudicated positives. None of the **95 completed controls** produced a finding. All **16 empty scopes** correctly abstained without an investigation.

| Model | Effort | Detected / adjudicated | Exact | Flagged / completed controls | Median worker seconds¹ | Reported tokens² |
|---|---|---:|---:|---:|---:|---:|
| GPT-6.2 Astra | low | 6/6 | 6 | 0/6 | 23.7 | 118,607 |
| | medium | 6/6 | 6 | 0/6 | 31.6 | 118,685 |
| | high | 6/6 | 6 | 0/6 | 31.0 | 118,711 |
| | xhigh | 6/6 | 6 | 0/6 | 32.0 | 119,093 |
| | max | 5/5 | 5 | 0/6 | 46.6 | 124,750 |
| GPT-6.1 Terra | none (Pi `off`) | 6/6 | 6 | 0/6 | 8.7 | 118,713 |
| | low | 6/6 | 6 | 0/6 | 7.7 | 118,595 |
| | medium | 6/6 | 6 | 0/6 | 11.3 | 118,790 |
| | high | 5/5 | 5 | 0/6 | 12.5 | 118,916 |
| | xhigh | 6/6 | 6 | 0/6 | 10.0 | 119,075 |
| | max | 6/6 | 6 | 0/5 | 24.3 | 123,667 |
| GPT-6.2 Sol | low | 6/6 | 6 | 0/6 | 7.1 | 118,596 |
| | medium | 6/6 | 6 | 0/6 | 7.3 | 118,708 |
| | high | 6/6 | 6 | 0/6 | 8.2 | 118,892 |
| | xhigh | 6/6 | 6 | 0/6 | 12.0 | 119,518 |
| | max | 6/6 | 6 | 0/6 | 17.3 | 123,850 |

¹ Per setting, median saved worker elapsed time over all 13 cases, including no-scope. Four workers ran concurrently. These are check durations, not provider latency or a statistically powered speed ranking.

² Sum of Pi-reported total tokens over the 12 metered candidate investigations per setting, including the incomplete control; 1,917,166 over 576 turns. No-scope cells explicitly recorded zero **requests**, with no token meter. All 576 turns recorded the selected route and provider effort, but none contained an independent response-model ID or provider-reported cost. Transport request counts for model-backed cases and amounts billed are unknown. Reviewer usage is separate.

**Exceptions.** The 96 positive findings yielded 95 distinct anonymous packets. The blind editor returned 93 admissible decisions; two provider errors left Astra max `gasket-a` and Terra high `tray-a` unresolved. Neither earned a hit or a miss, and neither was retried. Terra max `mill-b` read its entire eligible file, reported 10,406 tokens and submitted no finding. It also submitted a diagnostic that the intended audience and publication venue were unspecified; the worker saved the control as incomplete. Counting that as a quiet control would overstate coverage.

### What was tested

Six matched pairs of synthetic repositories compare: unnamed reports vs. a named measurement; an authorial faux-insight opener vs. a style guide quoting it; empty importance vs. a specific mechanical comparison; repeated instructions vs. necessary technical repetition; throat-clearing vs. meaningful uncertainty; and in-scope hype vs. the same text moved into an excluded file. A thirteenth repository has only excluded files and must abstain without inference. The expected file set is labeled independently of the worker's glob matcher.

The previously seen “Experts agree” passage, its control and the unrelated DPM acronym skill are **not** counted. Authors knew those smoke results and the candidate prompt. These are new examples, not evidence of independence from the feature design or a broad benchmark for real-world prose. No finding establishes authorship.

### Sequence and measurement

1. The feature was already implemented, and PR #1 existed. Its three-case, single-profile smoke trial did not cover the feature across settings. The historical implementation also did not follow documented test-first development for every behavior.
2. Before collecting new matrix outcomes, freeze the before/candidate builds, the 13 fixture commits, independent labels, exact evidence rules, scope, skill digest, blind review instructions and all 16 selections. Use Git-exported source, `npm ci`, `npm pack`, then fresh tarball installations. The recorded tarballs are for this evaluation; do not substitute a mutable checkout or an earlier smoke tarball.
3. Give **each** cell a fresh worker state, a profile-specific `.pi/settings.json` and one fixture. Both packed services receive the same pinned `POST /v1/skills` install request and the same committed `.code-crawler.json` via `POST /v1/repositories`. The two sides use `startWorker(database, 0, [])` to omit unrelated built-ins, including the general code reviewer. No skill implementation or synthetic finding is injected. Only read the watched job, saved run and findings through HTTP. The old service returns 404 for installation, then saves an incomplete run (`Configured check folder or module unavailable`) for the declared check. On this side the profile is **configured**, not observed at a model endpoint.
4. An independent GPT-6.2 Sol reviewer checked the upstream blob, runtime, tarball and installed-code digests, all fixture trees and all 208 baseline receipts against SQLite before issuing GO. Freeze SHA-256 `d6a5f929759aab87335f7b1097b6c6f6379bf5bde33ee66b9adf2c12293d0bf2`; baseline SHA-256 `140ad1902c82a475880c3164c06f027f24f68c7aeb3ace72e62ed1dd67a20388`. The frozen candidate collector requires that approval to match both hashes and rechecks every baseline receipt.
5. Candidate trials use the selected upstream skill and the ordinary Pi Durable investigation, source reads and `submit_review`. The runner checks the registered skill/profile/scope, pin, SHA and read coverage. For every model turn it checks the observed provider, model, requested Pi effort and provider thinking level; when supplied, the response-model ID must agree. Pi `off` is Terra's outbound `none`. The OAuth endpoint was checked against the selected Pi model configuration. Turn metadata is not an independent provider-side account or model certificate. Network request counts and billed cost are not inferred from turns or reported tokens.
6. Preserve each first attempt, including failures and unknown meters. Cells are keyed `build-side/profile/case/1`. Existing receipts are never overwritten; an interrupted cell requires accounting before resume. The actual run uses four concurrent workers, not an outcome-dependent subset. Build-independent tools do not judge quality from a failed load or from no eligible files.
7. Blind judgments use the same frozen criteria for every distinct finding. Only the scoped synthetic source, task, expected criterion/boundary, claim, summary, tags and evidence go to a **tool-less**, isolated Codex editor call. No profile/effort, run ID, latency, usage, row-order metadata or operator index is sent. Identical packets share a decision. A separate join checks exact source support mechanically. Unknown or invalid judgments stay pending. Reviewer turns are not investigator usage. The judge itself is GPT-6.2 Sol high, not a human gold standard; it can share biases with the investigators.

### Reproduce

Use the Linux x64 Node, Git, Pi and lock versions in `freeze.json`. Run from a fresh detached checkout of the **evidence** revision. Keep a private evidence directory outside version control. `PI_CODING_AGENT_DIR` should point to the existing, approved Pi OAuth profile: do not copy credentials. The account preflight rejects API-key overrides and checks the `openai-codex-responses` endpoint. The following commands intentionally distinguish offline checks from subscription-backed collection.

```sh
npm ci
node evals/no-ai-slop/verify.mjs    # verify the published results without model calls
node --test evals/no-ai-slop/*.test.mjs
export EVIDENCE="$PWD/.local/prose-replay"
bash evals/no-ai-slop/prepare.sh "$EVIDENCE"
```

In that **disposable** checkout, move the published `baseline.json` and `candidate.json` into a separate reference folder; both exports require new output files. Keep the original `freeze.json`. The collector independently rebuilds the plan and verifies the pins. If the artifact or runtime does not match, stop and investigate; do not name a different build the published one.

```sh
mkdir -p "$EVIDENCE/reference"
mv evals/no-ai-slop/{baseline,candidate}.json "$EVIDENCE/reference/"
env -u OPENAI_API_KEY -u CODEX_API_KEY PI_OFFLINE=1 \
  node evals/no-ai-slop/matrix.mjs base "$EVIDENCE"
sha256sum evals/no-ai-slop/{freeze,baseline}.json
```

Have the independent reviewer verify the new baseline and record their decision in `$EVIDENCE/review-go.json`: fields `verdict` (`GO`), `freeze` and `baseline` are the reviewed SHA-256s. A replay has its own run IDs/times and baseline hash; do not reuse the original approval. Then run:

```sh
env -u OPENAI_API_KEY -u CODEX_API_KEY PI_OFFLINE=1 \
  node evals/no-ai-slop/matrix.mjs candidate "$EVIDENCE"
node evals/no-ai-slop/report.mjs blind "$EVIDENCE"
env -u OPENAI_API_KEY -u CODEX_API_KEY PI_OFFLINE=1 \
  node evals/no-ai-slop/report.mjs judge "$EVIDENCE"
node evals/no-ai-slop/report.mjs export "$EVIDENCE"
```

`PI_OFFLINE=1` suppresses ancillary model discovery; these explicit candidate and adjudication runs use the configured subscription. Keep `$EVIDENCE/attempts`, durable Pi ledgers, judge conversations and operator profile files private.

### What is genuinely test-first

For the **new evaluation harness**, focused tests went red against the missing behavior before implementation: the profile list returned 0 instead of 16; an unavailable/partial observation had no admission classification; valid split anchors failed; blind payloads omitted the diagnosis; missing quality had no null semantics. The candidate gate initially accepted no specific reviewed-baseline contract. Later result-join tests caught missing verdicts, duplicate credit handling, control flags and safe evidence ranges. These tests passed after implementation (`node --test evals/no-ai-slop/*.test.mjs`). They exercise the evaluation, not the historical feature's development order.

Independent review also found that the first, unpublished export linked each judgment to a private blind-packet identifier. The focused regression `node --test --test-name-pattern='the public trial contains no private blind join key' evals/no-ai-slop/results.test.mjs` failed with `true !== false` before the projection change and passed afterward. Regenerating from the same private decisions removed only that field from 96 judgments. No model was called again; each verdict, reason, citation, score and per-setting total was unchanged.

For the **earlier product work**, the initial operator-path check saved an incomplete JS-module-style result before the implementation loaded Markdown. A later packaged Firefox check failed to locate the include-path label before its label/control repair. The original smoke’s first acronym result detected the term but also cited the whole document; a later smoke with different instructions received strict credit. None of those events was a pre-implementation all-profile baseline. The [standing feature rule](../../AGENTS.md) now requires both that baseline and red → green → refactor for every feature.
