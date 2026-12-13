"use client";

import type { ComponentProps, ReactElement } from "react";

import { ChevronRight } from "lucide-react";

import { cn } from "../lib/utils";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible";

/**
 * The steps an assistant took inside one turn (tool calls, reasoning), one line per step.
 *
 * Ported from the shadcn/ui `trace` component (base-nova). The running state pulses instead of
 * using the upstream `shimmer` utility, which belongs to `shadcn/tailwind.css`.
 */
export function Trace({ className, ...props }: ComponentProps<"div">): ReactElement {
  return (
    <div
      className={cn("flex w-full min-w-0 flex-col gap-2", className)}
      data-slot="trace"
      {...props}
    />
  );
}

export type TraceLineProps = ComponentProps<"span"> & {
  /** Omit for a finished step. */
  status?: "running" | "error" | "pending";
};

export function TraceLine({ className, status, ...props }: TraceLineProps): ReactElement {
  return (
    <span
      className={cn(
        "flex w-fit max-w-full min-w-0 items-center gap-2 text-caption text-muted-foreground",
        "data-[status=error]:text-destructive data-[status=pending]:opacity-60",
        "data-[status=running]:animate-pulse motion-reduce:animate-none",
        className,
      )}
      data-slot="trace-line"
      data-status={status}
      {...props}
    />
  );
}

export function TraceIcon({ className, ...props }: ComponentProps<"span">): ReactElement {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-4 shrink-0 items-center justify-center [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      data-slot="trace-icon"
      {...props}
    />
  );
}

export function TraceTitle({ className, ...props }: ComponentProps<"span">): ReactElement {
  return <span className={cn("min-w-0 truncate", className)} data-slot="trace-title" {...props} />;
}

export function TraceCollapsible({
  className,
  ...props
}: ComponentProps<typeof Collapsible>): ReactElement {
  return (
    <Collapsible
      className={cn("flex w-full min-w-0 flex-col", className)}
      data-slot="trace-collapsible"
      {...props}
    />
  );
}

export function TraceCollapsibleTrigger({
  children,
  className,
  ...props
}: ComponentProps<typeof CollapsibleTrigger>): ReactElement {
  return (
    <CollapsibleTrigger
      className={cn(
        "group/trace-trigger flex w-fit max-w-full min-w-0 cursor-pointer items-center gap-1 rounded-sm text-left",
        "text-muted-foreground transition-colors duration-fast ease-standard hover:text-foreground",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        "has-[[data-status=error]]:text-destructive",
        className,
      )}
      data-slot="trace-collapsible-trigger"
      {...props}
    >
      {children}
      <TraceIcon className="transition-transform duration-fast group-data-panel-open/trace-trigger:rotate-90 motion-reduce:transition-none">
        <ChevronRight />
      </TraceIcon>
    </CollapsibleTrigger>
  );
}

export function TraceCollapsibleContent({
  children,
  className,
  ...props
}: ComponentProps<typeof CollapsibleContent>): ReactElement {
  return (
    <CollapsibleContent
      className="h-(--collapsible-panel-height) min-w-0 overflow-hidden transition-[height] duration-base ease-standard data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none"
      data-slot="trace-collapsible-content"
      {...props}
    >
      <div
        className={cn(
          "mt-2 mb-1 ml-2 min-w-0 border-l border-border pr-1 pl-4 text-caption wrap-break-word text-muted-foreground",
          className,
        )}
      >
        {children}
      </div>
    </CollapsibleContent>
  );
}
