# Code Crawler project site

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users and purpose

A developer evaluating Code Crawler wants to know what a finding looks like
and how often the check gets it right. The landing page gives them a fixture
they can reason through and measured results they can inspect case by case.

A developer trying the tool needs to get from a local checkout to their first
saved finding. The guides walk them through starting a worker, watching a
repository and checking a claim against the lines at the inspected commit.
Returning operators use the same guides to configure a check or understand
an incomplete result.

## Product constraints

The public site explains the worker; following a guide takes the reader to
their own local browser or CLI to operate it. Both read the same saved records.
A finding is a claim to inspect. An empty result only describes what the check
examined; it does not certify the repository.

## Evidence

- The fee-policy example is a labeled fixture. The comment predicts a fee of
  200 cents; the function and its independent test agree on 500. The Findings
  screenshot in `src/assets/finding.webp` shows that example in the local app.
- The model benchmark compares the same crawler and prompt across models and
  reasoning efforts. Report detections alongside strict source support and
  flags on clean controls. The benchmark guide links counts to individual cases;
  `README.md` in this directory identifies the reviewed exports behind them.
- The older fee-check comparison measures a change to a deterministic rule.
  Keep it distinct from the model benchmark. When measured exports are absent,
  use only the evidence available, without filling gaps with estimates.
