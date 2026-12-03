---
name: Code Crawler
description: A quiet repository worklist for reading findings and committed evidence.
colors:
  primary: "#4555a5"
  primary-dark: "#adb7ff"
  primary-foreground: "#ffffff"
  primary-foreground-dark: "#191a1d"
  ring: "#5263bd"
  ring-dark: "#a8b4ff"
  secondary: "#ededf0"
  secondary-dark: "#2c2d32"
  secondary-foreground: "#41434b"
  secondary-foreground-dark: "#d8d9df"
  diff-added: "#e6f4ea"
  diff-added-dark: "#20382b"
  destructive: "#a22d36"
  destructive-dark: "#ffa5af"
  background: "#ffffff"
  background-dark: "#191a1d"
  card: "#ffffff"
  card-dark: "#1d1e22"
  foreground: "#25272c"
  foreground-dark: "#ececf1"
  muted-foreground: "#60636d"
  muted-foreground-dark: "#b0b1bc"
  border: "#dedfe4"
  border-dark: "#383a42"
  input: "#858790"
  input-dark: "#777a86"
  muted: "#f4f5f7"
  muted-dark: "#222328"
  accent: "#ecedf0"
  accent-dark: "#2e3037"
  sidebar: "#f6f6f8"
  sidebar-dark: "#141518"
  sidebar-foreground: "#383b43"
  sidebar-foreground-dark: "#dadbe3"
  sidebar-accent: "#e7e8ed"
  sidebar-accent-dark: "#2c2e35"
  sidebar-accent-foreground: "#21242a"
  sidebar-accent-foreground-dark: "#f2f3f6"
  sidebar-border: "#dddfe5"
  sidebar-border-dark: "#34353d"
typography:
  title:
    fontFamily: "system-ui, sans-serif"
    fontSize: "1.35rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  reader-title:
    fontFamily: "system-ui, sans-serif"
    fontSize: "1.55rem"
    fontWeight: 600
    lineHeight: 1.28
    letterSpacing: "-0.027em"
  body:
    fontFamily: "system-ui, sans-serif"
    fontSize: "0.91rem"
    lineHeight: 1.52
  row-title:
    fontFamily: "system-ui, sans-serif"
    fontSize: "0.89rem"
    fontWeight: 550
    lineHeight: 1.36
  row-source:
    fontFamily: "ui-monospace, monospace"
    fontSize: "0.735rem"
    lineHeight: 1.45
  label:
    fontFamily: "system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.4285714286
  input:
    fontFamily: "system-ui, sans-serif"
    fontSize: "1rem"
    lineHeight: 1.5
  code:
    fontFamily: "ui-monospace, monospace"
    fontSize: "0.875rem"
    lineHeight: 1.4285714286
rounded:
  control: "0.375rem"
  panel: "0.375rem"
  tag: "1rem"
spacing:
  tight: "0.25rem"
  row-gap: "0.5rem"
  control-inset: "0.75rem"
  panel-inset: "1.25rem"
  section-gap: "2rem"
  control-height: "2.5rem"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.control}"
    height: "{spacing.control-height}"
    padding: "0 0.75rem"
  button-secondary:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.control}"
    height: "{spacing.control-height}"
    padding: "0 0.75rem"
  button-ghost:
    textColor: "{colors.foreground}"
    rounded: "{rounded.control}"
    size: "1.75rem"
  text-action:
    textColor: "{colors.primary}"
  input:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    typography: "{typography.input}"
    rounded: "{rounded.control}"
    height: "{spacing.control-height}"
    padding: "0 0.75rem"
  sidebar-item:
    textColor: "{colors.sidebar-foreground}"
    rounded: "{rounded.control}"
    height: "2rem"
    padding: "{spacing.row-gap}"
  sidebar-item-current:
    backgroundColor: "{colors.sidebar-accent}"
    textColor: "{colors.sidebar-accent-foreground}"
    rounded: "{rounded.control}"
  filter-chip:
    textColor: "{colors.muted-foreground}"
    rounded: "0.38rem"
    height: "1.95rem"
    padding: "0 0.5rem"
  finding-tag:
    textColor: "{colors.muted-foreground}"
    rounded: "{rounded.tag}"
    padding: "0.08rem 0.5rem"
  source-panel:
    backgroundColor: "{colors.card}"
    rounded: "{rounded.panel}"
    padding: "{spacing.panel-inset}"
  finding-row:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    typography: "{typography.row-title}"
    padding: "0.63rem 1.45rem"
---

# Design System: Code Crawler

## Overview

**Creative North Star: "The Repository Worklist"**

Code Crawler takes its scan-and-open rhythm from Linear’s working issue list. Claims sit on white in light mode and graphite in dark mode. Indigo marks an action, keyboard focus or the item being inspected; it stays off the logo, tag dots and resting rows.

**Key Characteristics:**
- A neutral navigation rail and one continuous reading surface.
- Compact, ruled rows with complete, wrapping claims.
- Indigo for actions, focus and selection; monospace for recorded identifiers.

## Colors

`src/theme.css` defines paired light and system-dark roles; the `-dark` entries record the same roles under `prefers-color-scheme: dark`.

### Primary
- **Indigo** (`primary`, `ring`): use for actions and focus. A single icon identifies the current sidebar destination; a thin outline identifies the selected Memory node. Pair filled actions and the selected citation’s line number with `primary-foreground`.

### Secondary
- **Soft Gray / Charcoal** (`secondary`, `secondary-foreground`): use for the logo tile and default badges. The body of a cited source row uses `muted`; the gutter identifies the citation.

### Tertiary
- **Error Red** (`destructive`): use for written alerts and invalid field borders. Removed lines mix this role into the card at 9% and carry a minus sign.
- **Git addition** (`diff-added`): use the green tint only for an added diff line, with its `+` sign. Source and diff syntax keep the file grammar’s own colors.

### Neutral
- **Paper / Graphite** (`background`, `card`, `foreground`): the main ground, evidence panels, and reading ink. `muted-foreground` carries source paths, metadata and hints; `muted` sets off the list strip and row hover/focus.
- **Cool Rail** (`sidebar` and its text, accent and border roles): keep selection neutral, with a tonal fill and heavier type. Use `border` for quiet separation and the stronger `input` border for form fields.

**The Quiet Selection Rule.** Keep list and sidebar fills neutral. Put indigo on the selected icon, gutter or outline, and use the focus ring for keyboard navigation.

## Typography

System sans carries the interface. The list heading (1.35rem, 600) leads into claims (0.89rem, 550); the reader title (1.55rem, 600) gives a single claim more room. Body text (0.91rem, 1.52 line height) and compact labels sit below the claims. Source locations (0.735rem) and code panes (0.875rem) use system mono.

**The Recorded Detail Rule.** Set paths, symbols, revisions and code in monospace. Keep claims in sans and use tabular figures for counts and gutters.

## Layout

Use the sidebar-07 shell (`src/workspace-shell.tsx`, `src/ui/sidebar.tsx`): a 14.5rem sidebar or 3.35rem icon rail beside a single pane. Keep repository and current view in the breadcrumb. The Findings entry opens on the repository’s open findings, all tags and an empty search, with no row preselected. Detail takes over the same pane.

Align rows, group strip and filters on a shared inset (1.45rem). At 900px and below, put the claim and location above the tags and short ID and hide the chevron. Below 768px, replace the rail with a labelled left sheet (18rem, capped at 90vw). At 600px and below, tighten the inset to 1rem, hide branch context and let the search grow and wrap. Below 40rem, ordinary code lines wrap inside the pane; very long lines retain local scrolling.

Use the 0.25rem spacing unit: join labels to hints with `tight`, use `row-gap` in stacks and wraps, and use `control-inset` and `panel-inset` inside controls and panels.

## Elevation & Depth

**The Flat Workspace Rule.** Separate the sidebar, worklist and reader sections with tone and one-pixel rules. Give the mobile navigation sheet ambient depth and a 50% black scrim; keep rows and evidence panels flat.

## Shapes

Controls and contained evidence use gently rounded corners (0.375rem). Tags use an outlined capsule (1rem); the default dot inherits the label’s gray. Bare rows and section dividers run edge to edge without rounded card wrappers.

## Components

- **Actions and fields.** Filled indigo commits a form action; the outlined secondary button handles actions such as Copy Markdown. Inline actions are underlined, and the sidebar trigger is a ghost icon button. Ordinary fields and form buttons use the shared 2.5rem height; the native status and tag filters and search are denser. Keep field labels and written errors. Focus uses a 2px indigo outline with a 2px offset on ordinary controls, and a ring on sidebar items.
- **Navigation.** Group destinations under Repository, Inspections and Worker. The current item has a neutral fill and weight of 600; icon-only desktop destinations keep their labels and tooltips. The trigger or Ctrl/⌘+B toggles navigation. The mobile sheet has a close button and returns focus to the trigger when dismissed. Respect reduced motion on rail and sheet.
- **Finding rows.** Lead with the full claim; keep status, short ID, source location and wrapping tags visible. The row opens the claim; a separate location button opens its recorded evidence when available. Up/Down moves between claim buttons, Enter opens the focused claim, and Escape or Back to findings returns from detail to the filtered list and restores focus to the originating claim when present.
- **Committed evidence.** Keep path, line range and recorded commit visible above the Source / Changes controls. Changes compares the recorded commit to its first parent; old/new gutters and `+`/`−` signs carry meaning alongside the tints. Highlight cited line numbers in both views; tint the full cited row in Source. Shiki uses GitHub Light High Contrast and GitHub Dark High Contrast for both views. Keep text readable and selectable before highlighting and when it is unavailable.

## Do's and Don'ts

- **Do** let claims, source locations, and tags wrap.
- **Do** pair state colors with a label, marker shape, or diff sign.
- **Do** use the recorded path and revision to identify evidence.
- **Don't** turn the worklist into a card grid.
- **Don't** use green or teal as a dashboard brand color, or tint the workspace blue to signal selection.
