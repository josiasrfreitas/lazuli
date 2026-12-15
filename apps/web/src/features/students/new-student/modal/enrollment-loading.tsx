"use client";

import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogDescription,
  DialogPortal,
  DialogTitle,
  InlineSkeleton,
  ToastAlert,
} from "@lazuli/ui";
import type { ReactElement } from "react";

import copyPt from "../../../../i18n/pt";
import styles from "./enrollment-modal.module.css";
import { EnrollmentSurface } from "./enrollment-surface";
import form from "./form.module.css";
import scale from "./scale.module.css";

/** Fields per line of the first step: name; birth, CPF, RG, phone and e-mail; the same again. */
const LINES = [
  [form.s12],
  [form.s3, form.s3, form.s3, form.s3],
  [form.s12],
  [form.s3, form.s3, form.s3, form.s3],
  [form.s9, form.s3],
];
const STEPS = ["student", "class", "contract", "review"];

function LoadingFields(): ReactElement {
  return (
    <div aria-busy="true" className={form.canvas}>
      <p className="sr-only" role="status">
        {copyPt.loadingStudentRegistration}
      </p>
      {LINES.map((line, index) => (
        <div aria-hidden="true" className={form.row} key={index}>
          {line.map((span, field) => (
            <div className={`grid gap-1.5 ${span}`} key={field}>
              <InlineSkeleton className="h-3 w-20" />
              <InlineSkeleton className="h-9 w-full rounded-md" shape="block" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** The registration being resumed, in the frame it will open on. */
export function EnrollmentLoading({
  error,
  onRetry,
  onClose,
}: {
  error: string | undefined;
  onRetry: () => void;
  onClose: () => void;
}): ReactElement {
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open
    >
      <DialogPortal>
        <DialogBackdrop />
        <EnrollmentSurface>
          <div className={`${styles.frame} ${scale.scale}`}>
            <aside className={styles.rail}>
              <DialogTitle>{copyPt.continueRegister}</DialogTitle>
              <DialogDescription className="sr-only">
                {copyPt.checkTheStudentDataAndContinueThePendingSteps}
              </DialogDescription>
              {error ? null : (
                <div aria-hidden="true" className="grid gap-6 px-2 pt-2 max-[60rem]:hidden">
                  {STEPS.map((step) => (
                    <div className="flex items-center gap-3" key={step}>
                      <InlineSkeleton className="size-6 rounded-full" shape="block" />
                      <InlineSkeleton className="h-4 w-32" />
                    </div>
                  ))}
                </div>
              )}
            </aside>
            <div className={styles.main}>
              {error ? (
                <ToastAlert variant="destructive">
                  {error}
                  <Button onClick={onRetry} variant="secondary">
                    {copyPt.tryAgain2}
                  </Button>
                </ToastAlert>
              ) : (
                <LoadingFields />
              )}
            </div>
          </div>
        </EnrollmentSurface>
      </DialogPortal>
    </Dialog>
  );
}
