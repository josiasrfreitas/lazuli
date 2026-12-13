import copyPt from "../../i18n/pt";
import { Suspense, type ReactElement, type ReactNode } from "react";
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogPortal,
  DialogTitle,
} from "@lazuli/ui";

export function TeacherDialogBoundary({
  children,
  title,
  onClose,
}: {
  children: ReactNode;
  title: string;
  onClose: () => void;
}): ReactElement {
  return (
    <Suspense
      fallback={
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) onClose();
          }}
        >
          <DialogPortal>
            <DialogBackdrop />
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{title}</DialogTitle>
                <DialogDescription role="status">{copyPt.loadingProgress}</DialogDescription>
              </DialogHeader>
            </DialogContent>
          </DialogPortal>
        </Dialog>
      }
    >
      {children}
    </Suspense>
  );
}
