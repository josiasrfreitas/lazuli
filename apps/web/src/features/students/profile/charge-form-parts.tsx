"use client";
import type { ReactElement, ReactNode } from "react";
import { DialogClose, Button, ToastAlert, type ButtonVariant } from "@lazuli/ui";
import copyPt from "../../../i18n/pt";
import { RecordDialogFooter } from "./record-dialog";
import styles from "./charge-form.module.css";

/** The answer of the server stays beside the button that asked, where the person is looking. */
export function ChargeFormFooter({
  formId,
  submitLabel,
  pending,
  error,
  submitVariant = "primary",
  disabled = false,
  summary,
}: {
  formId: string;
  submitLabel: string;
  pending: boolean;
  error: string | undefined;
  submitVariant?: ButtonVariant;
  disabled?: boolean;
  summary?: ReactNode;
}): ReactElement {
  return (
    <>
      {summary && (
        <p className={styles.summary} role="status">
          {summary}
        </p>
      )}
      {error && <ToastAlert variant="destructive">{error}</ToastAlert>}
      <RecordDialogFooter>
        <DialogClose render={<Button variant="ghost" disabled={pending} />}>
          {copyPt.cancel}
        </DialogClose>
        <Button
          type="submit"
          form={formId}
          variant={submitVariant}
          loading={pending}
          disabled={disabled}
        >
          {submitLabel}
        </Button>
      </RecordDialogFooter>
    </>
  );
}
