import type { ComponentProps, ReactElement } from "react";

import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/utils";

const bubbleVariants = cva(
  "w-fit max-w-4/5 min-w-0 rounded-xl px-3 py-2 text-control wrap-break-word whitespace-pre-wrap",
  {
    variants: {
      variant: {
        muted: "bg-muted text-foreground",
        primary: "bg-primary text-primary-foreground",
        destructive: "bg-destructive-muted text-destructive",
      },
      align: {
        start: "self-start",
        end: "self-end",
      },
    },
    defaultVariants: { variant: "muted", align: "start" },
  },
);

export type BubbleProps = ComponentProps<"div"> & VariantProps<typeof bubbleVariants>;

/**
 * A filled speech bubble for a short message, usually the person's own turn.
 *
 * Ported from the shadcn/ui `bubble` component (base-nova). The upstream `tinted`, `secondary`,
 * `outline` and `ghost` variants use raw `oklch()` and `color-mix()` values and were left out.
 */
export function Bubble({ align, className, variant, ...props }: BubbleProps): ReactElement {
  return (
    <div
      className={cn(bubbleVariants({ align, variant }), className)}
      data-align={align ?? "start"}
      data-slot="bubble"
      data-variant={variant ?? "muted"}
      {...props}
    />
  );
}
