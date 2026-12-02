---
title: Configure Pi
description: Choose a model and reasoning effort for the worker and retry an incomplete review.
slug: docs/guides/pi
---
Pi is the v1 harness for the `pi-review` check. The operator chooses a
Pi-compatible provider, model and supported reasoning effort. The deterministic
source checks can run without a model.

## Select the worker's model

Configure and authenticate your provider in Pi under the user that runs the
worker. Set Pi's default provider and model; use its model-specific thinking
level or its default thinking level for effort. If you use a separate Pi
configuration directory, start the worker with `PI_CODING_AGENT_DIR` pointing
there. The worker reads these settings when it starts.

Restart the worker after changing the selection. Open **Settings** to check
the reported Pi model. An unavailable model, unsupported effort or missing
configuration leaves `pi-review` incomplete. The worker does not switch
providers to get a result.

Source opened during review can reach the **selected model provider**.
Choose an endpoint suitable for the repositories you watch. Git read access
and model-provider access are separate.

## What goes into a review

Pi can list committed sources, inspect observed relationships and read source
at the pinned revision. It submits a structured review: findings, diagnostics
and optional interpretations. The worker checks citations against the delivered
source reads and obtains excerpts from Git. A chat answer alone does not
complete a review.

The worker keeps a per-input SQLite transcript in its local state directory.
A new source read renews the investigation's progress allowance; eight
consecutive tool rounds without a new file stop a stalled investigation.
That is not a total-file, wall-time or finding limit.

## Retry a failed review

An unchanged poll or worker restart does not keep spending model calls on a
settled, incomplete attempt. Read the diagnostic, restore access or correct the
configuration, and request a retry:

```sh
node apps/cli/main.mjs inspect-repository --repo ID --check pi-review
```

Concurrent requests for that input share the attempt. A new revision or check
version is a separate job. To compare named profiles against known fixtures
without changing the worker's default model, see [Run and write evals](../evals/).
