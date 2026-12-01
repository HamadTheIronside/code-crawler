import type { ComponentProps } from "react";

// shadcn/ui New York input, with inset, focus and error roles from the local theme.
export function Input({ type, ...props }: ComponentProps<"input">) {
  return <input {...props} type={type} data-slot="input"
    className="h-control-height w-full min-w-0 rounded-control border border-input bg-card px-control-inset text-base tabular-nums placeholder:text-muted-foreground focus-visible:border-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive" />;
}
