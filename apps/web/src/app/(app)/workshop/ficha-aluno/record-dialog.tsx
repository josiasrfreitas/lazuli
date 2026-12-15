"use client";
import type { ReactElement, ReactNode } from "react";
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
import styles from "./ficha.module.css";

const CONTROL = ':is(button, input, textarea, [role="radio"][tabindex="0"]):not(:disabled)';

/** The first control of the body, then of the footer; a read-only dialog takes the focus itself. */
function firstControl(): HTMLElement | null {
  const dialog = document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
  const controls = dialog?.querySelectorAll<HTMLElement>(
    `[data-slot="dialog-body"] ${CONTROL}, [data-slot="dialog-footer"] ${CONTROL}`,
  );
  return (
    [...(controls ?? [])].find((item) => item.tabIndex >= 0 && !item.closest("[inert]")) ??
    dialog ??
    null
  );
}

/** Every dialog of the record: the height follows the content and only one opens at a time. */
export function RecordDialog({
  open,
  title,
  description,
  onClose,
  finalFocus,
  footer,
  wide = false,
  children,
}: {
  open: boolean;
  title: string;
  description: ReactNode;
  onClose: () => void;
  finalFocus?: (closeType: string) => HTMLElement | null;
  footer?: ReactNode;
  wide?: boolean;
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
          <DialogBody>
            <div className={styles.dialogBody}>{children}</div>
          </DialogBody>
          {footer && <DialogFooter>{footer}</DialogFooter>}
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
