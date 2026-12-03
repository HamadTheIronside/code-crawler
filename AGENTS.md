# Developing features: evaluation and TDD

For **every new Code Crawler feature**, evaluate the current behavior across
the operator’s selected models and efforts **before writing production code**.
This applies to a CLI, API or UI change just as it does to a crawler check.

1. **Freeze the comparison.** Pin the before-build commit and version the
   cases and scoring rules. For each behavior, specify the input, the expected
   observable evidence, and how to score it. Include a regression case and a
   clean control that exercises behavior that should keep working. Use the same
   cases, controls and scoring rules for every profile; report any extra
   profile-specific cases separately.
2. **List the live profiles in the evaluation plan.** Use the operator’s
   selections independently of the models used to implement or review the
   change. The current approved Codex set is:

   | Model | Distinct outbound reasoning efforts |
   | --- | --- |
   | `gpt-6.2-astra` | low, medium, high, xhigh, max |
   | `gpt-6.1-terra` (approved fallback) | none, low, medium, high, xhigh, max |
   | `gpt-6.2-sol` | low, medium, high, xhigh, max |

   Record the route, model and effort requested and what the runtime confirms. Pi `off`
   sends `none` on Terra; `minimal` sending `low` is not another profile.
   Do not substitute a model, effort or provider route without operator approval.
3. **Measure and keep the baseline.** Run the frozen cases and controls against
   the before build for each selection. For a profile-independent test, run it
   once and reference that shared result for each applicable selection; identify
   it as deterministic evidence, never as a model invocation. Keep the actual
   output: distinguish an observed behavior failure from an absent feature
   (e.g. no API to exercise), an unsupported selection, an incomplete attempt,
   or a case never run. If a capability is absent, retain the probe showing
   that and run the controls the old build supports. A missing API is not a
   pass; unrun is not measured.
4. **Develop each slice with test-driven development (TDD).**
   - **Red:** Write an automated behavior test at the appropriate unit,
     integration or UI entry point a caller actually uses. Run it before
     changing the implementation and confirm it fails for the intended missing
     behavior. A broken test setup is not red evidence.
   - **Green:** Make the smallest production change that passes that test.
     Rerun it; do not simulate the failure or weaken the assertion.
   - **Refactor:** With the behavior covered, clean up as needed and keep the
     tests green. The live feature comparison is not required at each refactor.
5. **Measure the finished feature.** Run the same case/scorer revision against
   the implementation commit with the same profiles. Preserve first attempts,
   including failures, and identify retries separately. The requirement is to
   measure, not to reach a score: do not drop cases or tune fixtures to improve
   the result.

**In the feature change**, give both kinds of evidence:

- For TDD, give the test command, the observed intended failure and the passing
  result. A test written after implementation is not test-first.
- For the evaluation, link the versioned before/after results and case/scorer
  revision. Include both build SHAs, replay commands and runtime settings. For
  each case and profile retain the observed evidence, score, control outcome,
  elapsed time and reported usage; mark unavailable measurements as unknown and
  explain coverage gaps. Keep private inputs and transcripts out of the repo.
  A one-profile smoke, an unrelated benchmark, or green CI cannot supply this
  comparison. A baseline reconstructed after implementation is retrospective.

For finding evaluations, the [eval guide](site/src/content/docs/docs/guides/evals/README.md)
shows the case format and `npm run eval` / `npm run compare` commands. The
[benchmark replay notes](evals/benchmark/method.md) show how to pin live runs
and export results without private transcripts.

## Reuse before building

Check existing components and dependencies first. Prefer a suitable maintained
library or standard platform feature over reimplementing it; keep custom code
for project-specific behavior the existing solution does not cover.

## Delivering to main

Normally push verified work directly to `main` without a separate PR or approval.
Whenever `origin/main` advances, pull it into the local `main` checkout and verify
that the upstream commit is an ancestor of local `HEAD`. Preserve uncommitted
changes and leave other worktrees alone.
