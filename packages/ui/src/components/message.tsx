import type { ComponentProps, ReactElement } from "react";

import { cn } from "../lib/utils";

export type MessageProps = ComponentProps<"div"> & {
  /** `end` places the turn on the trailing edge, as for the person's own message. */
  align?: "start" | "end";
};

/**
 * One turn of a conversation: the person's message or the assistant's reply.
 *
 * Ported from the shadcn/ui `message` component (base-nova) onto this package's tokens.
 */
export function Message({ align = "start", className, ...props }: MessageProps): ReactElement {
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

export function MessageHeader({ className, ...props }: ComponentProps<"div">): ReactElement {
  return (
    <div
      className={cn(
        "flex max-w-full min-w-0 items-center text-caption font-semibold text-muted-foreground",
        className,
      )}
      data-slot="message-header"
      {...props}
    />
  );
}

export function MessageFooter({ className, ...props }: ComponentProps<"div">): ReactElement {
  return (
    <div
      className={cn(
        "flex max-w-full min-w-0 items-center gap-1 text-caption text-muted-foreground group-data-[align=end]/message:justify-end",
        className,
      )}
      data-slot="message-footer"
      {...props}
    />
  );
}
