---
version: 1
slug: "src-app-tsx"
primary_target: "src/app.tsx"
related_targets: ["src/findings.tsx", "src/settings.tsx", "src/memory.tsx", "src/usage.tsx"]
---

# Operator dashboard

Open on all open findings for the selected repository, with no row selected.
Use the [shadcn/ui sidebar-07 block](https://ui.shadcn.com/blocks/sidebar)
for the desktop rail and mobile navigation sheet. Keep the claim, tags and
recorded location readable in each row. Arrow keys move between claims;
Enter opens one and Escape returns to the list.

Use the neutral light and graphite dark surfaces in [DESIGN.md](../../DESIGN.md).
Reserve indigo for actions, focus and selection; Git additions and removals
keep their semantic colors and signs. Reading findings and navigating
between views must not start a check.
