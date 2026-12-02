---
title: Getting started
description: Build the local app from a checkout and start or stop its headless worker.
slug: docs/guides/getting-started
---
You need Git and Node.js **24.15 or later in the 24.x line, or 26 or newer**.
The worker and browser run on your machine. The project website only hosts
documentation.

## Open the app

From the [project checkout](https://github.com/HamadTheIronside/code-crawler),
install the locked dependencies, build the browser client and start the worker:

```sh
npm ci
npm run build -w @code-crawler/web
node apps/cli/main.mjs start
```

`start` prints a PID and a loopback `url`. Open that URL. If the worker was
already running, `start` returns its address again. A new installation opens
with **Watch a repository**. Enter the absolute path to a Git repository with
a commit, or a Git URL you can read. Use code and tests you trust.

After the first inspection, look in **Findings**. If the list is empty, open
**Settings** to see whether the checks completed and what they examined.
[Watch a repository](../repositories/) explains remote access;
[Read the results](../results/) walks through a saved report.

## Leave it running or stop it

Closing the browser leaves the worker watching. Run these from the checkout:

```sh
node apps/cli/main.mjs status
node apps/cli/main.mjs stop
```

The default state directory is `~/.code-crawler`. To keep a separate instance,
set `CRAWLER_STATE` for both the worker and its CLI commands, and use a
different `CRAWLER_PORT` if another instance is listening. `npm run worker`
starts the foreground worker, normally at `127.0.0.1:43127`.

## Install from a local build

Run `npm pack` in the project root to build a local tarball. Install that
file into your chosen npm installation. The tarball includes the worker,
browser bundle, CLI and OpenAPI contract. The installed command is
`code-crawler`; for example, `code-crawler status` reads the same process
status as `node apps/cli/main.mjs status` from the checkout.

## Unattended startup and platform status

`node apps/cli/main.mjs startup-unit` **prints** a startup definition for
the current user. Inspect it before installing it with your service manager.
It does not activate a service. The outputs are a systemd user unit on Linux,
a LaunchAgent on macOS and a Task Scheduler logon task on Windows.

The Linux clean-install proof exercised the packed worker unprivileged,
with no browser open: it found a stale comment, observed its correction and
restored the issue after a restart. The [native packaged-client
run](https://github.com/HamadTheIronside/code-crawler/actions/runs/46780124058)
also passed on [Linux](https://github.com/HamadTheIronside/code-crawler/actions/runs/46780124058/job/143115796227),
[macOS](https://github.com/HamadTheIronside/code-crawler/actions/runs/46780124058/job/143115796246)
and [Windows](https://github.com/HamadTheIronside/code-crawler/actions/runs/46780124058/job/143115795662).
On each hosted runner it exercised Firefox and an actual user service
manager, checked a single running worker and recovered the saved revision
after a restart. This tested running user sessions, not a full OS reboot or
login event.
