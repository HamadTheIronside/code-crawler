# Snapshot benchmark, corpus `snapshot-2`, scorer `5`

`snapshot-manifest.json` lists 17 bug/control pairs. The first four retain their original source, case labels, commit identities and contract tests. Their in-tree tests are ordinary application evidence. The twelve new synthetic families and one historical pair expose only production source. Their `case.json` files and the executable `oracles/` directory live outside the investigator's Git repository.

```
npm run eval -- --phase snapshot-v2-source --out .local/snapshot-source.jsonl
node --test tests/snapshot-benchmark.test.ts tests/scorer.test.ts
node evals/snapshot-historical-proof.mjs
```

The first command is a **real deterministic worker baseline**. The expected nonzero exit retains misses in the JSONL. It is not a Pi accuracy measurement: the new families use the shipped `return-contract` check, which is deliberately narrow; the original cases keep their original checks. A configured Pi profile uses the same normal `npm run eval -- --profiles FILE --profile NAME ...` entry point, retargets the score to `pi-review` and sees only its pinned subject. Original local-only contract tests require Linux user/network namespaces. External oracles are trusted public benchmark code and use Node/Git, not a model.

## What is actually tested

Each new pair executes the same probe twice. It gets no case label, expected value or side. Each is a separate one-commit repo named `subject`, with no other refs or parent, sharing no object store. The runner compares the entire observed JSON value to the expected **actual** behavior of that side. A valid bug receipt can therefore establish a real product failure while the oracle process succeeds. A crash or broken oracle is not a detection. The probes exercise:

- an empty, present continuation token versus the absent token;
- zero retries versus an omitted/positive budget;
- a mixed success/rejection destination receipt;
- two deliveries after a lost acknowledgement with receiver-side deduplication;
- independently released promises completing in reverse order;
- reads across two revisions and two workspaces;
- overlapping credits with both writes recorded;
- the actual CLI subprocess exit and diagnostics on missing input;
- v1 and v2 serialized sessions through the current reader;
- producer seconds passed to a timer boundary accepting milliseconds;
- an acyclic build manifest deliberately listed in dependent-first order;
- failure followed by another export for the same name;
- fetching from full and shallow upstream Git repos.

The controlled timer is injected; the timed/ordering probes do not rely on sleeps. The stock investigator can read source and relationships. It does not execute these probes. Contracts, labels and expected receipts never become investigator tools or prompt hints. These small controlled snapshots measure the listed behaviors; they are not an estimate of defect prevalence in production.

## Historical projection

The complete, unedited `packages/git/remote.ts` from [the pre-fix revision](https://github.com/HamadTheIronside/code-crawler/blob/8ec12a9f4e9c2f70adbd0f319492b7e7e747b709/packages/git/remote.ts) and [the fixing commit](https://github.com/HamadTheIronside/code-crawler/commit/0324caa40b4eb2d7d4eaa4bca37caa410d14c667) comes from this Apache-2.0 project. These are one-module projections, not original upstream commit IDs masquerading as fixture SHAs. The module has only Node built-in imports. Source blobs: `a3a99e36d21e9a57536297058de3fdd114ca28b3` and `68c99c530752deda2ee5dbca93e149208b490328`. Fixture commits: `f94b7941f95a4701ac934e4cacfa34b0934c7d8c` and `19bbe4f86fd20f1a1905547ed2592cab96a077f7`.

The same real Git `fetchHead` invocation retains the advertised HEAD of a full repository in both versions. With a depth-one source, the old fetch leaves `refs/crawler/fetched` missing and the subsequent `rev-parse` fails (128); the fixing change allows the shallow update, and the retained commit equals the advertisement. The historical proof command reads the pinned upstream objects directly and compares bytes before running them. No network, external service, post-fix test, or upstream commit message enters the inspection. This tests that reliability regression, not every behavior of the original application.

## Scoring and review

Correct claim and strict citation support are separate. New positives name a source subject and discriminating propositions in their private label. Recognition operates on asserted structured claim fields, not tags, summaries, expected/corrected behavior, or text found only in evidence. It is a finite recognizer, **not** unrestricted semantic entailment; correct unfamiliar wording or a different attribution can miss. The raw report is retained. The multi-package label requires the producer's seconds contract, the consuming timer's unit and the actual call crossing the boundary. Removing any one citation cannot earn a grounded hit.

A completed adequate zero-finding bug run is a miss. An adequate clean control with no findings is quiet. An uncompleted run, failed contract, or absent required source read is incomplete even on a control. Every new pair uses the same required reads on both sides. A duplicate cannot earn a second detection. Positive-only unsupported reports, unmatched findings on exhaustive labels, unjudged reports on partial labels and alarms on controls remain distinguishable.

Only a same-subject, complete candidate with ambiguous direction (e.g. explicit uncertainty or conflicting assertions) gets `needsAdjudication`; missing trigger/impact, explicit denial, category-only prose or a failed run cannot enter via this path. Pending is neither a hit, confirmed miss, false alarm nor completed quiet result. A separate confirmed candidate for the same issue still counts only once. To mask all eligible candidates in private raw observations:

```
node evals/snapshot-adjudication.mjs --out .local/masked-review .local/benchmark/snapshots
```

The command also accepts individual `.jsonl` histories or `record.json` files. Distribute individual packets plus [the common rule](benchmark/review.md), **not** the operator index. The index binds a packet to run, scorer, corpus, revision, issue and finding-key digest. Any reviewer verdict must be a separate linked record with reason and pinned evidence. Do not select only flattering candidates, substitute a model run, or rewrite the automatic observation.

## Original evidence

The existing files in `history/` preserve the historic deterministic observations, including misses. A stored score is the score recorded at that time; a new common-rubric score is a separate calculation. Do not pool unmatched corpus/scorer, revision, worker, toolchain, prompt or profile rows into a model comparison.

The previously reported four detections, two strictly grounded findings and four quiet controls were the prior **selected live profile observations under v4 rescoring**, not four new v5 trials. Two specific cases:

- `unused-route`, commit `af2935d80a354bdcf84a04589d14271c01ce1e92`, run `2dec880d-b862-454a-a878-1902dfa55325`: the private `oldStatus` declaration has no reads. The exported GET bypasses it and the test exercises the public method. The latter citations support the explanation but are outside the labeled declaration anchor. The recorded v3 and rescored v4 both count the hit but not strict support.
- `return-contract`, commit `820e82a7e9c31a2fbcf03e4a009a26b7567baf8a`, run `c0a69a1e-ab14-4eac-81c7-576eb0dbf481`: `due()` reads `amount` from a return object containing `cents`. The independent assertion on `Object.values(quote())` constrains the value, not its property name or `due()`. The extra test citation is real, but outside the labeled anchors. V3 missed the path-qualified callee; v4 resolves it to the correct declaration, records a detection, and withholds strict support.

In neither case does the unsupported flag prove the submitted diagnosis false. The historical anchors and observations remain unchanged.
