"use client";

import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type ComponentPropsWithoutRef,
} from "react";

import { joinSkeletonClock } from "../lib/skeleton-clock";
import { cn } from "../lib/utils";

export type InlineSkeletonProps = ComponentPropsWithoutRef<"span"> & {
  /** Use blocks for headings, badges and numeric readings; text keeps a soft line ending. */
  shape?: "text" | "block";
};

/** Placeholder for one fetched value inside otherwise-static copy or controls. */
export const InlineSkeleton = forwardRef<HTMLSpanElement, InlineSkeletonProps>(
  ({ className, shape = "text", ...props }, ref) => {
    const block = useRef<HTMLSpanElement>(null);
    useImperativeHandle<HTMLSpanElement | null, HTMLSpanElement | null>(ref, () => block.current);
    useLayoutEffect(() => (block.current ? joinSkeletonClock(block.current) : undefined), []);
    return (
      <span
        {...props}
        aria-hidden="true"
        className={cn(
          "lz-skeleton inline-block h-3 w-6 shrink-0 bg-muted-foreground/20 align-middle",
          shape === "block" ? "rounded-sm" : "rounded-full",
          className,
        )}
        data-slot="inline-skeleton"
        ref={block}
      />
    );
  },
);

InlineSkeleton.displayName = "InlineSkeleton";
