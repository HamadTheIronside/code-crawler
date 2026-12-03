# Code Crawler operator app

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users and purpose

A developer runs one local worker and returns to the browser to see what
changed in a watched repository. Reading a finding must not start a check.
On entry, show all open findings for the current repository as a searchable
list, with status set to Open, all tags included, and no finding preselected.
Scan changes, checks, worker settings, and repository navigation stay in the sidebar.
The primary task is to inspect the claim, compare its evidence with committed
source, and organize the finding using tags. The Memory view connects
features across workspaces; Settings explains what the worker is watching
and lets the operator change its polling intervals.

## Usage and skill checks

**Usage** answers “what ran on this repository?” from saved inspection
records. A Pi investigation covers one revision and check version; retries
are separate attempts. Show which attempts contributed measurements, so a
missing token count cannot be mistaken for zero. Opening Usage runs no checks.

In **Settings → Skill checks**, an operator selects a Markdown skill, defines
the review task and previews which committed files it covers. Installing a
skill or previewing its scope does not run the model. Enabling the check
schedules it for that watch; disabling it preserves its findings and history.

## Constraints

The browser and CLI share the worker's versioned protocol. A repo selection is
a view, not a change to the worker's monitoring scope. Status, evidence and
coverage gaps must remain attributable to their repository and revision.
Both keyboard and graph navigation reach the same evidence. The browser has
no worker credentials, model configuration fields, or remote publishing actions.

## Evidence

Product views use persisted worker records. The fixtures and specimen page
are for repeatable proofs; never substitute them for an empty repository.
