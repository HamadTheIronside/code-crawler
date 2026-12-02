---
title: Watch a repository
description: Choose a local or remote Git source, supply private access and understand polling.
slug: docs/guides/repositories
---
In the browser, choose **Watch a repository** (or **Add repository** after the
first watch). Enter an absolute local path or the repository's Git URL. The
worker inspects the advertised default branch. Untracked files, unstaged edits
and other branches in your checkout are outside that snapshot.

## Use the CLI

```sh
node apps/cli/main.mjs register-repository --directory /absolute/path/to/repo
node apps/cli/main.mjs list-watches
```

For a remote, use `watch-repository --source URL` in place of
`register-repository`. Each watch has a `repo` ID, branch, revision, current
runs and polling times. `select-repository --repo ID` sets a persistent
default for queries such as `list-issues`. An explicit `--repo` wins;
mutations such as tag edits still name their repository.

The worker fetches into a private bare repository in its state directory and
retains inspected commits. After downtime it reports on the head it catches
up to, not on every intervening commit. Switching the selected repository
in the browser changes the view; all registered watches keep running.

## Connect a private repository

Set up read access for the **operating-system user that runs the worker**.
For HTTPS, configure that user's Git credential helper. For SSH, load the key
into an agent available to the worker and verify the host key in advance.
Git runs without prompts, and SSH uses batch mode and strict host-key checking.
Do not put a token or password in the repository URL.

Check `git ls-remote --symref URL HEAD` in the same environment. You should see
the default branch and commit without an interactive prompt. Then register the
URL. If access fails, inspect the watch diagnostic in Settings or
`list-watches`. A failed watch does not prevent other watches from running.

The watch uses read-only Git operations. Private source opened by
**model-backed** checks can reach your configured provider: [review the Pi
configuration](../pi/) before watching private code.

## Git and package polling

Git polls default to **300 seconds**. The worker also polls registry metadata
for direct dependency releases, by default every **3,600 seconds**. Settings
edits apply across the worker. You can change one interval independently:

```sh
node apps/cli/main.mjs update-settings --git-poll-seconds 600
node apps/cli/main.mjs get-settings
```

A release finding relates the new publication to affected workspaces,
declared ranges and local imports. When available, it includes the publisher's
versioned changelog from an integrity-checked archive; the worker does not
install that archive. Missing notes are not evidence of an API change.
