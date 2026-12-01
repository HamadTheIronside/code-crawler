import type { ComponentProps } from "react";

// shadcn/ui New York secondary badge. Long operator-defined tags may wrap.
export function Badge(props: ComponentProps<"span">) {
  return <span {...props} data-slot="badge" data-variant="secondary"
    className="inline-flex max-w-full items-center rounded-control bg-secondary px-row-gap py-tight text-xs font-medium wrap-anywhere text-secondary-foreground" />;
}
