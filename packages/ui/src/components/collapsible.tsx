"use client";

import type { ReactElement } from "react";

import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";

import { cn } from "../lib/utils";

/** A section whose panel opens and closes from its trigger. */
export function Collapsible(props: CollapsiblePrimitive.Root.Props): ReactElement {
  return <CollapsiblePrimitive.Root data-slot="collapsible" {...props} />;
}

export function CollapsibleTrigger(props: CollapsiblePrimitive.Trigger.Props): ReactElement {
  return <CollapsiblePrimitive.Trigger data-slot="collapsible-trigger" {...props} />;
}

/**
 * Opacity and a short rise only, so nothing around the panel is animated; instant under reduced
 * motion. The content below moves in one step.
 */
const fadeMotion = [
  "transition-[opacity,translate] duration-base ease-standard motion-reduce:transition-none",
  "data-[starting-style]:-translate-y-1 data-[starting-style]:opacity-0",
  "data-[ending-style]:-translate-y-1 data-[ending-style]:opacity-0",
].join(" ");

/** The content below follows the panel. The clip margin leaves room for the focus ring at the edge. */
const heightMotion = [
  "h-(--collapsible-panel-height) overflow-clip [overflow-clip-margin:4px]",
  "transition-[height,opacity] duration-slow ease-standard motion-reduce:transition-none",
  "data-[starting-style]:h-0 data-[starting-style]:opacity-0",
  "data-[ending-style]:h-0 data-[ending-style]:opacity-0",
].join(" ");

const motions = { none: undefined, fade: fadeMotion, height: heightMotion };

export type CollapsibleContentProps = CollapsiblePrimitive.Panel.Props & {
  /** `fade` moves only the panel; `height` also slides what is below it, for a list of sections. */
  motion?: "none" | "fade" | "height";
};

export function CollapsibleContent({
  className,
  motion = "none",
  ...props
}: CollapsibleContentProps): ReactElement {
  const own = motions[motion];
  return (
    <CollapsiblePrimitive.Panel
      className={
        typeof className === "function" ? (state) => cn(own, className(state)) : cn(own, className)
      }
      data-slot="collapsible-content"
      {...props}
    />
  );
}
