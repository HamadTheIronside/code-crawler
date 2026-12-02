---
title: Code Crawler documentation
description: Start a local worker, connect a repository and inspect your first finding.
slug: docs
sidebar:
  label: Overview
---
Code Crawler watches a Git repository and checks its committed TypeScript. The
worker records what it examined, what it found and where the evidence came from.
The browser and CLI are two ways to read those records.

**New here? [Start the local app](./guides/getting-started/)**, then open
**Watch a repository**. You can try it on a small local Git checkout before
connecting a remote.

## Work with a repository

- [Watch a repository](./guides/repositories/) — choose a Git source, connect private access and see when the worker polls.
- [Read the results](./guides/results/) — open a saved finding, trace calls in Memory and diagnose an incomplete check.
- [Configure Pi](./guides/pi/) — choose the provider, model and reasoning effort for model-backed review.

## Work on checks

- [Model and effort benchmark](./guides/benchmark/) — compare the frozen crawler on matched cases, inspect the blind historical pair, and read lifecycle mistakes separately.
- [Run and write evals](./guides/evals/) — measure what the worker actually reported against a labeled fixture and a clean control.
- [Add a private check](./guides/checks/) — load JavaScript checks from a local folder or a watched repository.

## What a result tells you

A finding is an allegation you can inspect. For example, a comment predicts a
fee of 200 cents, but both the function and its independent contract test say
500. A completed check only covers the inputs and patterns it examined; an
empty list does not certify the repository. Code Crawler reports evidence.
It does not fix code or push test branches.
