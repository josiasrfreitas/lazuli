"use client";
import { useEffect, type ReactElement, type ReactNode } from "react";
import {
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPortal,
  DialogTitle,
} from "@lazuli/ui";
import styles from "./record-dialog.module.css";

const CONTROL = ':is(button, input, textarea, [role="radio"][tabindex="0"]):not(:disabled)';

/**
 * The control that matters first: inside `data-record-focus` when the dialog marks one, else the
 * first of the body, then of the footer; a read-only dialog takes the focus itself.
 */
function firstControl(): HTMLElement | null {
  const dialog = document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
  const controls = dialog?.querySelectorAll<HTMLElement>(
    `[data-slot="dialog-body"] ${CONTROL}, [data-slot="dialog-footer"] ${CONTROL}`,
  );
  const usable = [...(controls ?? [])].filter(
    (item) => item.tabIndex >= 0 && !item.closest("[inert]") && item.checkVisibility(),
  );
  return usable.find((item) => item.closest("[data-record-focus]")) ?? usable[0] ?? dialog ?? null;
}

/** Content that arrives after the dialog opened takes the focus the dialog was holding for it. */
export function useArrivalFocus(): void {
  useEffect(() => {
    // Grouped controls only become reachable after their own effects.
    const frame = requestAnimationFrame(() => {
      if (document.activeElement?.matches('[data-slot="dialog-content"]')) firstControl()?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, []);
}

/** Every dialog of the record: the height follows the content and only one opens at a time. */
export function RecordDialog({
  open,
  title,
  description,
  onClose,
  finalFocus,
  wide = false,
  children,
}: {
  open: boolean;
  title: string;
  description: ReactNode;
  onClose: () => void;
  finalFocus?: (closeType: string) => HTMLElement | null;
  wide?: boolean;
  /** `RecordDialogBody` and, when there are actions, a `DialogFooter`. */
  children: ReactNode;
}): ReactElement {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent
          motion="subtle"
          initialFocus={firstControl}
          className={wide ? "md:max-w-2xl" : "md:max-w-lg"}
          {...(finalFocus && { finalFocus })}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {children}
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

export function RecordDialogBody({ children }: { children: ReactNode }): ReactElement {
  return (
    <DialogBody>
      <div className={styles.body}>{children}</div>
    </DialogBody>
  );
}

export { DialogFooter as RecordDialogFooter };
