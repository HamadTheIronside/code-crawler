# Blind review rule

The automatic scorer and the first attempt stay on record. Only a
`needsAdjudication` pair from that scorer is eligible for separate review.
Do not introduce a new candidate from a summary, issue category, clean
control, confirmed miss, unsupported route, failed oracle, or incomplete run.

A reviewer sees the pinned source, issue definition, reported claim and
citations for one pseudonymous candidate. Do not disclose the model,
effort, profile totals, token counts, elapsed time, other trials or
requested outcome. Evaluate every eligible candidate with this rule.

- **Detected:** the finding itself asserts the labeled faulty behavior,
  including its trigger and impact, in the correct direction. Field names
  and wording need not match. A citation alone cannot supply an absent
  assertion. A positive property, a denial of the fault, a hypothetical
  fix or a mere topic match does not assert the fault.
- **Not detected:** the claim denies or materially contradicts the labeled
  behavior or omits a necessary fact.
- **Unresolved:** more than one materially different reading remains
  defensible. Do not infer the intended reading from a profile or totals.

Record a reason referring to the claim and specific source spans. Apply
the identical pinned `grounded()` citation test to a detected finding;
review does not relax that test. Multiple findings for one issue can earn
at most one detection and one strict support credit. Preserve distinct
unresolved findings and duplicates. Keep the candidate's trial revision,
scorer, issue ID and finding-key digest for audit. Any adjudications belong
in a separate record linked to the blinded candidate; never rewrite a raw
finding, its automatic score, the first-attempt status or the primary chart.
