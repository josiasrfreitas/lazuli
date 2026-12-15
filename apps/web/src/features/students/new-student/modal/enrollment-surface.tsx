import { DialogContent, type DialogContentProps } from "@lazuli/ui";
import type { ReactElement, Ref } from "react";

/** Large, with the page still around it: a modal, not a screen. Only a phone gives it everything. */
export function EnrollmentSurface(
  props: Omit<DialogContentProps, "className"> & { ref?: Ref<HTMLDivElement> },
): ReactElement {
  return (
    <DialogContent
      {...props}
      className="inset-x-auto left-1/2 h-[min(60rem,calc(100dvh-3.5rem))] max-h-none w-[min(94rem,calc(100vw-3.5rem))] max-w-none -translate-x-1/2 overflow-hidden p-0 max-[60rem]:h-[calc(100dvh-1.5rem)] max-[60rem]:w-[calc(100vw-1.5rem)] max-[40rem]:h-dvh max-[40rem]:w-screen max-[40rem]:rounded-none md:w-[min(94rem,calc(100vw-3.5rem))] md:max-w-none md:max-[60rem]:w-[calc(100vw-1.5rem)]"
    />
  );
}
