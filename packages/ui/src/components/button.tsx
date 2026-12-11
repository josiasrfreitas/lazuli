import type { ReactElement } from "react";

import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle } from "lucide-react";

import { cn } from "../lib/utils";

export const buttonVariants = cva(
  [
    // Stable hook for styles/components/control-variants.css: a trigger that renders a Button
    // replaces data-slot, but keeps the class.
    "lz-button relative inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap",
    "text-control font-semibold transition-colors duration-fast ease-standard",
    // Pedra presses the button slightly; values that differ from the teacher area live in
    // styles/components/control-variants.css.
    "enabled:active:scale-(--lz-button-press-scale)",
    "focus-visible:outline-none focus-visible:shadow-focus",
    "disabled:pointer-events-none disabled:opacity-disabled",
    "[&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ],
  {
    variants: {
      variant: {
        primary:
          "bg-primary text-primary-foreground shadow-(--lz-button-shadow) hover:bg-primary-hover active:bg-primary-active",
        secondary: [
          "border border-(color:--lz-button-secondary-border) bg-secondary text-secondary-foreground",
          "hover:bg-(--lz-button-secondary-hover) hover:text-(--lz-button-secondary-hover-foreground) active:bg-(--lz-button-secondary-active)",
        ],
        ghost: [
          "bg-transparent text-foreground",
          "hover:bg-(--lz-button-ghost-hover) hover:text-(--lz-button-ghost-hover-foreground) active:bg-(--lz-button-ghost-active)",
        ],
        text: "bg-transparent text-muted-foreground underline-offset-4 hover:text-foreground hover:underline",
        destructive:
          "bg-destructive text-destructive-foreground shadow-(--lz-button-shadow) hover:bg-destructive-hover active:bg-destructive-active",
        "destructive-ghost":
          "bg-transparent text-destructive hover:bg-destructive-muted active:bg-destructive-muted",
        "destructive-outline":
          "border border-destructive/40 bg-transparent text-destructive hover:bg-destructive-muted active:bg-destructive-muted",
        success:
          "bg-success text-success-muted shadow-(--lz-button-shadow) hover:bg-success/90 active:bg-success/80",
        warning:
          "border border-warning/40 bg-transparent text-warning hover:bg-warning-muted active:bg-warning-muted",
        info: "border border-info/40 bg-transparent text-info hover:bg-info-muted active:bg-info-muted",
        link: "bg-transparent text-interactive underline-offset-4 hover:text-brand-link-hover hover:underline focus-visible:text-brand-link-hover active:text-interactive-active",
      },
      size: {
        inline: "min-h-control-sm gap-1.5 rounded-sm",
        sm: "h-control-sm gap-1.5 rounded-sm px-3",
        "compact-responsive": "h-11 gap-1.5 rounded-sm px-3 sm:h-control-sm",
        "icon-compact-responsive": "size-11 rounded-sm sm:size-control-sm",
        md: "h-control-md gap-2 rounded-md px-4",
        lg: "h-control-lg gap-2 rounded-lg px-5",
        "icon-sm": "size-control-sm rounded-sm",
        "icon-md": "size-control-md rounded-md",
        "icon-lg": "size-control-lg rounded-lg",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  },
);

export type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>["variant"]>;
export type ButtonSize = NonNullable<VariantProps<typeof buttonVariants>["size"]>;

export type ButtonProps = ButtonPrimitive.Props &
  VariantProps<typeof buttonVariants> & {
    /** Prevents duplicate actions while preserving the button's dimensions and accessible name. */
    loading?: boolean;
  };

export function Button({
  children,
  className,
  disabled,
  loading = false,
  size,
  type = "button",
  variant,
  ...props
}: ButtonProps): ReactElement {
  return (
    <ButtonPrimitive
      aria-busy={loading || undefined}
      className={cn(buttonVariants({ size, variant }), className)}
      data-loading={loading || undefined}
      data-slot="button"
      disabled={disabled || loading}
      type={type}
      {...props}
    >
      {loading ? (
        <LoaderCircle aria-hidden="true" className="absolute size-4 animate-spin" />
      ) : null}
      <span
        className={cn(
          "inline-flex min-w-0 max-w-full items-center justify-center gap-[inherit]",
          loading && "opacity-0",
        )}
      >
        {children}
      </span>
    </ButtonPrimitive>
  );
}
