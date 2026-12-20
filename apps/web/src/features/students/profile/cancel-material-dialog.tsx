"use client";
import { useState, type FormEvent, type ReactElement } from "react";
import { Button, Field, Label, Textarea, ToastAlert, toastManager } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { RecordDialog, RecordDialogBody, RecordDialogFooter } from "./record-dialog";

const MIN_REASON_LENGTH = 3;
const MAX_REASON_LENGTH = 2000;

export type CancelMaterialTarget = { orderId: string; name: string; openCents: number };

/** Cancels one material charge: the reason is required and the amount still open is shown. */
export function CancelMaterialDialog({
  target,
  open,
  onClose,
}: {
  target: CancelMaterialTarget;
  open: boolean;
  onClose: () => void;
}): ReactElement {
  const utils = trpc.useUtils();
  const [reason, setReason] = useState("");
  const [commandId] = useState(() => crypto.randomUUID());
  const mutation = trpc.finance.cancelMaterialOrder.useMutation({
    onSuccess: async () => {
      await Promise.all([utils.finance.invalidate(), utils.students.invalidate()]);
      toastManager.add({ title: copyPt.cancelMaterialDone, type: "success" });
      onClose();
    },
  });
  const trimmed = reason.trim();
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (trimmed.length < MIN_REASON_LENGTH || mutation.isPending) return;
    mutation.mutate({ orderId: target.orderId, reason: trimmed, commandId });
  };
  return (
    <RecordDialog
      open={open}
      title={formatMessage(copyPt.formatCancelMaterialNamed, target.name)}
      description={copyPt.cancelMaterialDescription}
      onClose={() => {
        if (!mutation.isPending) onClose();
      }}
    >
      <form onSubmit={submit}>
        <RecordDialogBody>
          <p className="text-sm">
            {formatMessage(copyPt.formatCancelMaterialOpenAmount, money(target.openCents))}
          </p>
          <Field>
            <Label htmlFor="cancel-material-reason">{copyPt.cancelMaterialReasonLabel}</Label>
            <Textarea
              id="cancel-material-reason"
              name="cancel-material-reason"
              size="sm"
              rows={3}
              autoComplete="off"
              maxLength={MAX_REASON_LENGTH}
              value={reason}
              disabled={mutation.isPending}
              onChange={(event) => setReason(event.target.value)}
            />
            <p className="text-caption text-muted-foreground">{copyPt.cancelMaterialReasonHint}</p>
          </Field>
          {mutation.error && (
            <ToastAlert variant="destructive">{mutation.error.message}</ToastAlert>
          )}
        </RecordDialogBody>
        <RecordDialogFooter>
          <Button type="button" variant="ghost" disabled={mutation.isPending} onClick={onClose}>
            {copyPt.cancelMaterialKeep}
          </Button>
          <Button
            type="submit"
            variant="destructive"
            disabled={trimmed.length < MIN_REASON_LENGTH || mutation.isPending}
          >
            {copyPt.cancelMaterialConfirm}
          </Button>
        </RecordDialogFooter>
      </form>
    </RecordDialog>
  );
}
