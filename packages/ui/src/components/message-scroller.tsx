"use client";

import type { ComponentProps, ReactElement } from "react";

import { MessageScroller as MessageScrollerPrimitive } from "@shadcn/react/message-scroller";
import { ArrowDown } from "lucide-react";

import { cn } from "../lib/utils";
import { Button } from "./button";

/**
 * Scroll container for a conversation: follows the reply while it streams, stops following when
 * the person scrolls away, and anchors a new turn at the top of the viewport.
 *
 * Ported from the shadcn/ui `message-scroller` component (base-nova). Behavior comes from the
 * headless `@shadcn/react/message-scroller`; the upstream `scroll-fade-*` and `scrollbar-*`
 * utilities belong to `shadcn/tailwind.css`, which this package does not load. This file is the
 * only allowed consumer of `@shadcn/react` (docs/decisions/0029, enforced by lint).
 */
export function MessageScrollerProvider(
  props: ComponentProps<typeof MessageScrollerPrimitive.Provider>,
): ReactElement {
  return <MessageScrollerPrimitive.Provider {...props} />;
}

export function MessageScroller({
  className,
  ...props
}: ComponentProps<typeof MessageScrollerPrimitive.Root>): ReactElement {
  return (
    <MessageScrollerPrimitive.Root
      className={cn("relative flex size-full min-h-0 flex-col overflow-hidden", className)}
      data-slot="message-scroller"
      {...props}
    />
  );
}

export function MessageScrollerViewport({
  className,
  ...props
}: ComponentProps<typeof MessageScrollerPrimitive.Viewport>): ReactElement {
  return (
    <MessageScrollerPrimitive.Viewport
      className={cn(
        "scrollbar-subtle size-full min-h-0 min-w-0 overflow-y-auto overscroll-contain rounded-md",
        "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        "data-pending-scroll:invisible",
        className,
      )}
      data-slot="message-scroller-viewport"
      {...props}
    />
  );
}

export function MessageScrollerContent({
  className,
  ...props
}: ComponentProps<typeof MessageScrollerPrimitive.Content>): ReactElement {
  return (
    <MessageScrollerPrimitive.Content
      className={cn("flex h-max min-h-full flex-col gap-8 pt-2 pr-2 pb-6", className)}
      data-slot="message-scroller-content"
      {...props}
    />
  );
}

export function MessageScrollerItem({
  className,
  scrollAnchor = false,
  ...props
}: ComponentProps<typeof MessageScrollerPrimitive.Item>): ReactElement {
  return (
    <MessageScrollerPrimitive.Item
      className={cn("min-w-0 shrink-0", className)}
      data-slot="message-scroller-item"
      scrollAnchor={scrollAnchor}
      {...props}
    />
  );
}

export type MessageScrollerButtonProps = Omit<
  ComponentProps<typeof MessageScrollerPrimitive.Button>,
  "aria-label" | "children" | "render"
> & {
  /** Accessible name, in the interface language. */
  "aria-label": string;
};

/** Floating button that returns to the latest message; visible only away from that edge. */
export function MessageScrollerButton({
  className,
  direction = "end",
  ...props
}: MessageScrollerButtonProps): ReactElement {
  return (
    <MessageScrollerPrimitive.Button
      className={cn(
        "absolute left-1/2 -translate-x-1/2 shadow-md transition-[translate,opacity] duration-base ease-standard",
        "data-[active=false]:pointer-events-none data-[active=false]:opacity-0",
        "data-[direction=end]:bottom-3 data-[direction=end]:data-[active=false]:translate-y-2",
        "data-[direction=start]:top-3 data-[direction=start]:data-[active=false]:-translate-y-2",
        "motion-reduce:transition-none",
        className,
      )}
      data-direction={direction}
      data-slot="message-scroller-button"
      direction={direction}
      render={<Button size="icon-sm" variant="secondary" />}
      {...props}
    >
      <ArrowDown aria-hidden="true" className={direction === "start" ? "rotate-180" : undefined} />
    </MessageScrollerPrimitive.Button>
  );
}
