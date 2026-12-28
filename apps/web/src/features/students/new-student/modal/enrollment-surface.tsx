import { DialogContent, cn, type DialogContentProps } from "@lazuli/ui";
import type { ReactElement, Ref } from "react";

/** Large, with the page still around it: a modal, not a screen. */
const LARGE = "[--wide:94rem] [--tall:60rem]";
/**
 * As wide as its two parts. With something received the list takes more room on the left, so
 * the marks stay under the pointer.
 */
const SHEET =
  "[--wide:64rem] [--tall:52rem] has-[[data-paid]]:[--wide:73rem] min-[80rem]:has-[[data-paid]]:-translate-x-[calc(50%+2.25rem)] min-[85rem]:has-[[data-paid]]:-translate-x-[calc(50%+4.5rem)] transition-[width,translate] duration-(--lz-duration-slow) ease-(--lz-ease-standard) motion-reduce:transition-none";

/** Only a phone gives it everything. */
export function EnrollmentSurface({
  size = "large",
  ...props
}: Omit<DialogContentProps, "className"> & {
  ref?: Ref<HTMLDivElement>;
  size?: "large" | "sheet";
}): ReactElement {
  return (
    <DialogContent
      {...props}
      className={cn(
        size === "large" ? LARGE : SHEET,
        "inset-x-auto left-1/2 h-[min(var(--tall),calc(100dvh-3.5rem))] max-h-none w-[min(var(--wide),calc(100vw-3.5rem))] max-w-none -translate-x-1/2 overflow-hidden p-0 max-[60rem]:h-[calc(100dvh-1.5rem)] max-[60rem]:w-[calc(100vw-1.5rem)] max-[40rem]:h-dvh max-[40rem]:w-screen max-[40rem]:rounded-none md:w-[min(var(--wide),calc(100vw-3.5rem))] md:max-w-none md:max-[60rem]:w-[calc(100vw-1.5rem)]",
      )}
    />
  );
}
