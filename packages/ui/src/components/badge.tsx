import type { ReactElement } from "react";

import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/utils";

export const badgeVariants = cva(
  // Pedra: a status is tone and text, no line (decision 0028). The border keeps the box size; its
  // colour and the neutral tone come from styles/components/control-variants.css, where the
  // teacher area keeps its tinted outline.
  [
    "lz-badge inline-flex shrink-0 items-center rounded-sm border border-(color:--lz-badge-border) leading-none",
  ],
  {
    variants: {
      size: {
        sm: "h-[1.3125rem] w-fit justify-center px-2 text-micro font-semibold",
        field: "h-control-sm w-full min-w-0 justify-start px-2.5 text-control font-normal",
      },
      variant: {
        neutral: "bg-(--lz-badge-neutral) text-muted-foreground",
        success: "bg-success-muted text-success",
        warning: "bg-warning-muted text-warning",
        destructive: "bg-destructive-muted text-destructive",
        info: "bg-info-muted text-info",
        "over-capacity": "bg-over-capacity-muted text-over-capacity",
      },
    },
    defaultVariants: {
      size: "sm",
      variant: "neutral",
    },
  },
);

export type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>["variant"]>;

export type BadgeProps = useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>;

export function Badge({ className, render, variant, size, ...props }: BadgeProps): ReactElement {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant, size }), className),
      },
      props,
    ),
    render,
    state: { slot: "badge", variant, size },
  });
}
