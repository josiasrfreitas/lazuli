import type { ComponentProps, MouseEvent, ReactElement } from "react";

import { cn } from "../lib/utils";

/**
 * A bordered group that presents a text control and its attached actions as one field.
 *
 * Ported from the shadcn/ui `input-group` component (base-nova), reduced to the multiline
 * composition a prompt needs. Actions are this package's `Button`, placed in an addon.
 *
 * `inline` is its compact form: the control rests at one line with the addon beside it, at the
 * level of the last line while the text grows. Anything else in the group takes a row below.
 */
export function InputGroup({
  className,
  inline = false,
  ...props
}: ComponentProps<"div"> & { inline?: boolean }): ReactElement {
  return (
    <div
      className={cn(
        "group/input-group flex w-full min-w-0 flex-col rounded-lg border border-input bg-field",
        "data-inline:flex-row data-inline:flex-wrap data-inline:items-end",
        "transition-[border-color,box-shadow] duration-fast ease-standard",
        "has-[[data-slot=input-group-control]:focus-visible]:border-ring has-[[data-slot=input-group-control]:focus-visible]:shadow-focus",
        "has-[[data-slot=input-group-control]:disabled]:opacity-disabled",
        className,
      )}
      data-inline={inline || undefined}
      data-slot="input-group"
      role="group"
      {...props}
    />
  );
}

/** A row of actions or hints below the control, or beside it in an inline group. Clicking its empty area focuses the control. */
export function InputGroupAddon({
  className,
  onClick,
  ...props
}: ComponentProps<"div">): ReactElement {
  function focusControl(event: MouseEvent<HTMLDivElement>): void {
    onClick?.(event);
    // A click inside a portaled popup bubbles here through React, not through the DOM.
    if (!(event.target instanceof Element) || !event.currentTarget.contains(event.target)) return;
    if (event.target.closest("button, a, [role=combobox]") !== null) return;
    event.currentTarget.parentElement
      ?.querySelector<HTMLElement>("[data-slot=input-group-control]")
      ?.focus();
  }
  return (
    // The keyboard reaches the control directly; this click target is a pointer convenience.
    <div
      className={cn(
        "flex w-full cursor-text items-center gap-2 px-3 pb-3 text-caption text-muted-foreground",
        "group-data-inline/input-group:w-auto group-data-inline/input-group:shrink-0",
        "group-data-inline/input-group:gap-1 group-data-inline/input-group:p-1",
        className,
      )}
      data-slot="input-group-addon"
      onClick={focusControl}
      {...props}
    />
  );
}

export function InputGroupTextarea({
  className,
  ...props
}: ComponentProps<"textarea">): ReactElement {
  return (
    <textarea
      className={cn(
        // About three lines at rest; grows with the text up to the maximum, then scrolls. Where
        // `field-sizing` is not supported the field keeps its resting height and scrolls.
        "scrollbar-subtle field-sizing-content flex max-h-60 min-h-24 w-full min-w-0 flex-1 resize-none",
        "overflow-y-auto rounded-lg bg-transparent px-4 py-3",
        "text-body text-foreground outline-none placeholder:text-muted-foreground",
        "disabled:cursor-not-allowed",
        "group-data-inline/input-group:max-h-40 group-data-inline/input-group:min-h-0",
        "group-data-inline/input-group:py-2 group-data-inline/input-group:pr-1",
        className,
      )}
      data-slot="input-group-control"
      {...props}
    />
  );
}
