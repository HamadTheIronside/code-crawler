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
