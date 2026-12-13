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
 * motion. Height is not animated: the content below moves in one step.
 */
const fadeMotion = [
  "transition-[opacity,translate] duration-base ease-standard motion-reduce:transition-none",
  "data-[starting-style]:-translate-y-1 data-[starting-style]:opacity-0",
  "data-[ending-style]:-translate-y-1 data-[ending-style]:opacity-0",
].join(" ");

export type CollapsibleContentProps = CollapsiblePrimitive.Panel.Props & {
  /** `fade`: the panel fades and rises in when it opens and out when it closes. */
  motion?: "none" | "fade";
};

export function CollapsibleContent({
  className,
  motion = "none",
  ...props
}: CollapsibleContentProps): ReactElement {
  const own = motion === "fade" ? fadeMotion : undefined;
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
