# Code Crawler operator app

## Platform

web

## Users and purpose

A developer runs one local worker and returns to the browser to see what
changed in a watched repository. Reading a finding must not start a check.
The primary task is to inspect the claim, compare its evidence with committed
source, and organize the finding using tags. The Memory view connects
features across workspaces; Settings explains what the worker is watching
and lets the operator change its polling intervals.

## Constraints

The browser and CLI share the worker's versioned protocol. A repo selection is
a view, not a change to the worker's monitoring scope. Status, evidence and
coverage gaps must remain attributable to their repository and revision.
Both keyboard and graph navigation reach the same evidence. The browser has
no worker credentials, model configuration fields, or remote publishing actions.

## Evidence

Product views use persisted worker records. The fixtures and specimen page
are for repeatable proofs; never substitute them for an empty repository.
