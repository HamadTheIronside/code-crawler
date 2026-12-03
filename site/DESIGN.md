---
name: Code Crawler public homepage
description: A dark reading surface for inspecting a finding and its measured results.
colors:
  paper: "#101010"
  surface: "#1c1c1c"
  ink: "#f5f5f5"
  muted: "#bcbcbc"
  quiet: "#a3a3a3"
  hairline: "#404040"
  control-edge: "#828282"
  wash: "#303030"
  stage: "#242424"
  signal: "#b2cefa"
  focus: "#85b5ff"
typography:
  display:
    fontFamily: "Manrope, system-ui, sans-serif"
    fontSize: "clamp(2.2rem, 5vw, 4.125rem)"
    fontWeight: 615
    lineHeight: 1.06
    letterSpacing: "-.04em"
  headline:
    fontFamily: "Manrope, system-ui, sans-serif"
    fontSize: "clamp(2rem, 3.6vw, 3rem)"
    fontWeight: 615
    lineHeight: 1.06
    letterSpacing: "-.04em"
  body:
    fontFamily: "Manrope, system-ui, sans-serif"
    fontSize: "1rem"
    lineHeight: 1.6
  source-label:
    fontFamily: "ui-monospace, monospace"
    fontSize: ".82rem"
    lineHeight: 1.5
rounded:
  action: ".5rem"
  finding: ".85rem"
  plot: ".75rem"
  terminal: ".65rem"
spacing:
  row: ".5rem"
  panel: "1.25rem"
  gutter: "clamp(1.125rem, 3vw, 2rem)"
  chapter: "clamp(3.75rem, 8vw, 7rem)"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.action}"
    padding: ".55rem 1rem"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.action}"
    padding: ".55rem 1rem"
  navigation:
    textColor: "{colors.muted}"
  test-reveal:
    textColor: "{colors.signal}"
  terminal:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.terminal}"
  setting-select:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    padding: ".4rem .55rem"
---

# Design System: Code Crawler public homepage

## Overview

**Creative North Star: "The open finding"**

The public landing page gives the fee claim, its source lines and the independent checkout test a shared reading surface. The headline is centered; once the reader reaches the finding, text aligns to the left like the code beside it.

Paseo is the reference for the continuous dark field, quiet navigation and light primary action. The identifying details belong to Code Crawler: its mark, saved finding, revision, benchmark and local commands.

**Key Characteristics:**
- One dark field from navigation through setup.
- A light action above a quieter row of measured outcomes.
- Evidence that opens in place.

## Colors

**Interaction.** The primary action is white. Evidence links and the test disclosure use restrained blue; selection uses that same blue behind dark text. Keyboard focus has its own brighter blue outline. Source code, control borders, the brand mark and the favicon stay monochrome.

**Neutral.** Use equal RGB channels for homepage surfaces. The field is near-black; charcoal separates the finding, source, terminal and inspector. The plot highlights its faster/more-detections corner in gray, in both Canvas and the static PNGs. Ink carries headings and values, muted carries explanations, and quiet recedes to the line numbers.

**The series key rule.** In the benchmark, blue `#0072B2` means Astra, orange `#C75B12` means Terra and teal `#008466` means Sol. Keep each color paired with its model name; none is a verdict on a setting. Sol’s teal is a data color only, never a homepage UI color.

## Typography

Manrope carries headings, prose and controls. Hero, chapter and finding headings share weight and tracking; the finding title sits between prose and chapter size (`clamp(1.65rem, 2.7vw, 2.35rem)`). The hero description stops at 46ch; chapter introductions have 67ch. At phone widths the hero uses `clamp(2rem, 8.9vw, 2.7rem)` and can take three lines.

Use monospace for paths, revisions, source, commands and the three inspector metrics. Below those metrics, the selected setting’s evidence counts read as muted Manrope prose (.875rem, line height 1.55). The three headline fractions and exact table use tabular figures.

## Layout

The header, hero, example and chapter contents share a centered shell (68rem maximum, including its gutters). Chapter rules span the page. Three compact outcome columns keep their own denominator and caption even on phones.

The finding gives the claim 0.85 parts to the source's 1.15. At 48rem and below, the finding, local setup and guide columns stack in reading order. At 32rem and below the brand sits above navigation. The plot follows its own breakpoint: at 48rem and above its inspector sits to the right; below that it sits underneath, with three values side by side.

## Elevation & Depth

**The seam rule.** Separate the claim from the source with a one-pixel seam and a change of background. The seam turns horizontal when the panes stack. Neither pane needs a shadow.

## Shapes

Round the outside of an artifact, leaving its internal divisions square. Actions have smaller corners than the finding frame. Reserve circles for plotted observations and their series key; guides and outcome counts sit directly on the page.

## Components

- **Navigation and actions.** Muted text links underline on hover. “Inspect a finding” is filled and includes a small stroked arrow; “Get started” is outlined. Hover changes their fills. Keyboard focus has a 2px outline with a 3px offset.
- **Finding and test.** The compact header identifies the fixture and file; the claim pane begins with the finding itself. The source pane pairs numbered code with its revision. Its native disclosure opens below the code and links directly to the independent test line.
- **Benchmark inspector.** Horizontal position measures time, vertical position measures bugs found, and bubble area encodes reports. Pointing at a bubble or choosing a setting updates both the three metrics and the `<output>` linked to the select. The output gives strictly supported detections out of that setting’s detections, then flagged clean inspections out of its matched clean inspections. With scripting off the static plot remains.
- **Exact results.** The native disclosure contains a scrollable table; model and effort stay pinned as other columns scroll. Keep the interpretation visible below the disclosure, even when it is closed: “A flag on a clean revision records a report, not a confirmed false claim.”
- **Local checkout.** Give the commands a thin frame and a labeled header. Commands wrap at narrow widths. Related guides below it are text links with short descriptions, separated from setup by a single rule.

## Do's and Don'ts

- Do keep a fraction beside the words that explain what was counted.
- Do show the source revision and link to the test that resolves the claim.
- Don't use the chart's model colors to mean pass or fail.
- Don't substitute a promotional illustration for the inspectable finding.
