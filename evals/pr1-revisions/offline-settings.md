# Offline settings: comparison frozen before the fix

Before build: `68ea3a9e7c865bd41881107c25e9adbec9488e3a`. The test and its assertions are the cases and scorer: `PI_OFFLINE=1 node --test tests/offline-skill-settings.test.ts`. Each case starts a real disposable worker, registers a committed Git repository, uses the Settings API or generated CLI, and reads back the persisted run. To disconnect a source, rename the synthetic local upstream and observe the failed Git refresh. No database state is injected. Only normal allowed source paths are requested. The HTTP peer is a tool-call script on loopback; **no inference** takes place.

| Case | Expected observable evidence, one pass or fail per test |
|---|---|
| Disable | A CLI disable takes effect on the retained revision for an immediate explicit run; it returns the ordinary unavailable-check receipt. No new skill requests, no active job; previous receipt unchanged, including across restart. |
| Narrow | A Settings scope edit changes the saved check version and reads only `docs/setup.md` on the retained commit. No old broader source list is supplied after the edit. |
| Repin | After two successfully installed pins, both upstreams become unavailable. Restoring the first retained pin reuses its original completed receipt with no second model job. |
| Restart | With no upstream, the first explicit request on a cold worker uses the persisted scope/version and prior receipt, not the default built-in set. |
| Online control | When the upstream returns and advances, the new commit is inspected, the diagnostic clears and the original receipt remains intact. |
| No-head control | A new unreachable watch has no HEAD, no current jobs, and rejects activation until its first snapshot. |

The shared deterministic outcomes apply independently to the exact 16 configured profiles in [the pinned profile manifest](../no-ai-slop/freeze.json): `openai-codex/gpt-6.2-astra` low/medium/high/xhigh/max, `gpt-6.1-terra` none (Pi off)/low/medium/high/xhigh/max, `gpt-6.2-sol` low/medium/high/xhigh/max. Reconciliation chooses the check/version and dispatches or reuses its job *before* a provider is called. The script observes the resulting allowed source list; it makes no writing, prompt, or model-quality judgment. No Codex route, effort, token usage, or billed cost is observed in this comparison. The historical prose results remain pinned to `d138d702`.

[Before](offline-before.json): four intended failures and both controls passed. [After](offline-after.json): all six passed on the same fixtures, including after the shutdown refactor. The first uncommitted green run also passed all six checks. The recorded timings in the after file identify the committed first implementation and refactor separately.
