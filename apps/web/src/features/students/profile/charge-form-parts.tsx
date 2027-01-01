"use client";
import type { ReactElement } from "react";
import { DialogClose, Button, ToastAlert } from "@lazuli/ui";
import copyPt from "../../../i18n/pt";
import { RecordDialogFooter } from "./record-dialog";

/** The answer of the server stays beside the button that asked, where the person is looking. */
export function ChargeFormFooter({
  formId,
  submitLabel,
  pending,
  error,
}: {
  formId: string;
  submitLabel: string;
  pending: boolean;
  error: string | undefined;
}): ReactElement {
  return (
    <>
      {error && <ToastAlert variant="destructive">{error}</ToastAlert>}
      <RecordDialogFooter>
        <DialogClose render={<Button variant="ghost" disabled={pending} />}>
          {copyPt.cancel}
        </DialogClose>
        <Button type="submit" form={formId} variant="primary" loading={pending}>
          {submitLabel}
        </Button>
      </RecordDialogFooter>
    </>
  );
}
