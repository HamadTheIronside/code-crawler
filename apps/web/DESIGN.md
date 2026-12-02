# Web component conventions

The local findings list and settings forms use system type for reading, monospace
for source locations, dark ink on quiet panels and a green focus outline.
Default HTML headings and explicit labels establish the reading order. Never
rely on color alone for errors: retain help text and add an associated message.

`src/theme.css` maps Tailwind and shadcn/ui roles onto a 4px base unit:
`tight` (1 unit) joins a label and hint; `row-gap` (2) separates content and
wrapping tags; `control-inset` (3) pads an input; `panel-inset` (5) aligns
the list content with fields; `section-gap` (8) separates independent groups.
`control-height` (10) gives inputs a consistent target. Use role classes instead
of adjusting individual margins. Parent stacks own gaps; components own padding.
A new spacing need belongs in the shared layout or scale.

`panel`, `stack`, `wrap`, and `field` are reusable layouts. Titles, source names
and tags may wrap. The local New York [input](https://ui.shadcn.com/r/styles/new-york-v4/input.json)
and [badge](https://ui.shadcn.com/r/styles/new-york-v4/badge.json) variants
adapt shadcn/ui to these roles. See `src/specimen.tsx` for a component-only
example before composing screens. Run `npm run dev -w @code-crawler/web` and
open `/specimen.html` for the specimens. Use the worker's own URL for product
screens: their source, findings, and settings requests require the same origin.

### Reading committed evidence

A finding's source location opens the citation at its recorded path and full
commit ID. **Changes** compares that commit to its first parent; neither side
comes from the checkout. The worker supplies native Git hunk coordinates and
redacts complete blobs before sending text. A root commit, missing parent,
rename, or mode-only change is labeled rather than displayed as an empty diff.

Source and diff share the [Shiki](https://shiki.style/guide/best-performance)
TextMate renderer. It loads a local JS worker, the GitHub Light High Contrast
theme, and the file's grammar on demand. React renders token text; the operator
can select text, navigate by keyboard, jump to a cited range or go to a line.
Files over 128 Ki code units and unknown grammars stay plain. The source preview
initially requests up to 1 MiB, with an explicit full-file read; diff previews
above 1 MiB on either side retain metadata. Neither limit changes `get-source`
for existing API and CLI callers.
