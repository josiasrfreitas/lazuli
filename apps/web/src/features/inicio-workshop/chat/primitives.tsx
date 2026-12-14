import { cn } from "@lazuli/ui/lib/utils";
import type { ComponentProps, MouseEvent, ReactElement } from "react";

/*
 * Copies of the chat spike's ported shadcn/ui pieces (`packages/ui/src/components/input-group.tsx`,
 * `bubble.tsx` and `message.tsx` on `chat-inicio-spike`), kept in the prototype so the workshop
 * does not import across checkouts. The chosen direction adopts the spike's shared versions.
 */

export function InputGroup({ className, ...props }: ComponentProps<"div">): ReactElement {
  return (
    <div
      className={cn(
        "flex w-full min-w-0 flex-col rounded-lg border border-input bg-field",
        "transition-[border-color,box-shadow] duration-fast ease-standard",
        "has-[[data-slot=input-group-control]:focus-visible]:border-ring has-[[data-slot=input-group-control]:focus-visible]:shadow-focus",
        className,
      )}
      data-slot="input-group"
      role="group"
      {...props}
    />
  );
}

/** A row of actions below the control. Clicking its empty area focuses the control. */
export function InputGroupAddon({
  className,
  onClick,
  ...props
}: ComponentProps<"div">): ReactElement {
  function focusControl(event: MouseEvent<HTMLDivElement>): void {
    onClick?.(event);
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
        "scrollbar-subtle field-sizing-content flex max-h-60 min-h-16 w-full min-w-0 flex-1 resize-none",
        "overflow-y-auto rounded-lg bg-transparent px-4 py-3",
        "text-body text-foreground outline-none placeholder:text-muted-foreground",
        "disabled:cursor-not-allowed",
        className,
      )}
      data-slot="input-group-control"
      {...props}
    />
  );
}

/** The person's own turn: a filled bubble on the trailing edge. */
export function Bubble({ className, ...props }: ComponentProps<"div">): ReactElement {
  return (
    <div
      className={cn(
        "w-fit max-w-4/5 min-w-0 self-end rounded-xl bg-muted px-3 py-2 text-control wrap-break-word whitespace-pre-wrap text-foreground",
        className,
      )}
      data-slot="bubble"
      {...props}
    />
  );
}

export function Message({
  align = "start",
  className,
  ...props
}: ComponentProps<"div"> & { align?: "start" | "end" }): ReactElement {
  return (
    <div
      className={cn(
        "group/message relative flex w-full min-w-0 gap-2 text-control text-foreground data-[align=end]:flex-row-reverse",
        className,
      )}
      data-align={align}
      data-slot="message"
      {...props}
    />
  );
}

export function MessageContent({ className, ...props }: ComponentProps<"div">): ReactElement {
  return (
    <div
      className={cn(
        "flex w-full min-w-0 flex-col gap-3 wrap-break-word group-data-[align=end]/message:items-end",
        className,
      )}
      data-slot="message-content"
      {...props}
    />
  );
}
