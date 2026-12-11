"use client";

import { forwardRef } from "react";

import { Toggle as TogglePrimitive } from "@base-ui/react/toggle";
import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group";

import { cn } from "../lib/utils";

export type SegmentedControlSize = "sm" | "md";

export type SegmentedControlProps = Omit<
  ToggleGroupPrimitive.Props<string>,
  "value" | "defaultValue" | "onValueChange" | "multiple"
> & {
  /** The selected item, or `null` when nothing is selected. */
  value: string | null;
  /** Fires with the new selection; pressing the selected item again clears it. */
  onValueChange: (value: string | null) => void;
  /** Marks the group invalid and exposes its state to assistive technologies. */
  invalid?: boolean;
  size?: SegmentedControlSize;
  contrast?: "default" | "high";
  /** Wrap labelled choices in narrow forms. */
  wrap?: boolean;
};

/**
 * Inline single-choice control for a handful of options (≤ 5) where a
 * dropdown would cost extra clicks. One Tab stop; arrow keys move between
 * items. Name the group via `aria-label` or `aria-labelledby`.
 */
export const SegmentedControl = forwardRef<HTMLDivElement, SegmentedControlProps>(
  (
    {
      className,
      contrast = "default",
      invalid = false,
      onValueChange,
      size = "md",
      value,
      wrap = false,
      ...props
    },
    ref,
  ) => (
    <ToggleGroupPrimitive
      {...props}
      aria-invalid={invalid || undefined}
      className={cn(
        [
          "group/segmented inline-flex w-fit max-w-full items-stretch gap-0.5 rounded-full border border-transparent bg-muted p-0.5",
          "transition-colors duration-fast ease-standard motion-reduce:transition-none",
          "aria-invalid:border-destructive",
          "data-disabled:cursor-not-allowed data-disabled:opacity-disabled",
          contrast === "high" && "border-border-strong bg-background",
          controlSize(size, wrap),
          wrap && "flex-wrap rounded-2xl",
        ],
        className,
      )}
      data-contrast={contrast}
      data-invalid={invalid || undefined}
      data-size={size}
      data-slot="segmented-control"
      onValueChange={(groupValue) => {
        onValueChange(groupValue[0] ?? null);
      }}
      ref={ref}
      value={value === null ? [] : [value]}
    />
  ),
);

SegmentedControl.displayName = "SegmentedControl";

export type SegmentedControlItemProps = TogglePrimitive.Props & {
  value: string;
};

export const SegmentedControlItem = forwardRef<HTMLButtonElement, SegmentedControlItemProps>(
  ({ className, ...props }, ref) => (
    <TogglePrimitive
      {...props}
      className={cn(
        [
          "inline-flex min-w-0 flex-auto select-none items-center justify-center whitespace-nowrap rounded-full",
          // The 1px Pedra border is paid for by 1px less padding, so segments keep main's width.
          "px-2.75 teacher:px-3 border border-transparent text-caption font-medium text-muted-foreground outline-none",
          "transition-[background-color,border-color,color,box-shadow] duration-fast ease-standard motion-reduce:transition-none",
          // `outline-none` above cancelled the old outline focus; the double ring is a shadow.
          "hover:text-foreground focus-visible:shadow-focus",
          // Pedra: the pressed segment is marked by a line, never a shadow (guideline 4).
          "data-pressed:border-interactive data-pressed:bg-accent data-pressed:font-semibold data-pressed:text-accent-foreground",
          "teacher:border-0 teacher:data-pressed:inset-ring teacher:data-pressed:inset-ring-interactive",
          "data-disabled:pointer-events-none",
          "group-data-[size=sm]/segmented:min-h-6 group-data-[size=md]/segmented:min-h-8",
          "group-data-[size=md]/segmented:px-3.75 teacher:group-data-[size=md]/segmented:px-4",
        ],
        className,
      )}
      data-slot="segmented-control-item"
      ref={ref}
    />
  ),
);

SegmentedControlItem.displayName = "SegmentedControlItem";

function controlSize(size: SegmentedControlSize, wrap: boolean): string {
  if (size === "sm") return wrap ? "min-h-control-sm" : "h-control-sm";
  return wrap ? "min-h-control-md" : "h-control-md";
}
