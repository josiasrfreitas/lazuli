"use client";
import { useState, type FormEvent, type ReactElement } from "react";
import { Button, Field, Label, Textarea, ToastAlert, toastManager } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { RecordDialog, RecordDialogBody, RecordDialogFooter } from "./record-dialog";
import type { PlannedBook } from "./student-book-groups";

const MIN_REASON_LENGTH = 3;
const MAX_REASON_LENGTH = 2000;

/** Drops a book the contract promised and never charged: the reason is required and kept. */
export function RemovePlannedBookDialog({
  book,
  onClose,
}: {
  book: PlannedBook;
  onClose: () => void;
}): ReactElement {
  const utils = trpc.useUtils();
  const [reason, setReason] = useState("");
  const [commandId] = useState(() => crypto.randomUUID());
  const mutation = trpc.finance.removePlannedBook.useMutation({
    onSuccess: async () => {
      await Promise.all([utils.finance.invalidate(), utils.students.invalidate()]);
      toastManager.add({ title: copyPt.removePlannedBookDone, type: "success" });
      onClose();
    },
  });
  const trimmed = reason.trim();
  const name = book.name ?? copyPt.bookToSet;
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (trimmed.length < MIN_REASON_LENGTH || mutation.isPending) return;
    mutation.mutate({
      contractId: book.contractId,
      semester: book.semester,
      reason: trimmed,
      commandId,
    });
  };
  return (
    <RecordDialog
      open
      title={formatMessage(copyPt.formatRemovePlannedBookNamed, name)}
      description={copyPt.removePlannedBookDescription}
      onClose={() => {
        if (!mutation.isPending) onClose();
      }}
    >
      <form onSubmit={submit}>
        <RecordDialogBody>
          <Field>
            <Label htmlFor="remove-planned-book-reason">{copyPt.removePlannedBookReason}</Label>
            <Textarea
              id="remove-planned-book-reason"
              name="remove-planned-book-reason"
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
            {copyPt.removePlannedBookKeep}
          </Button>
          <Button
            type="submit"
            variant="destructive"
            disabled={trimmed.length < MIN_REASON_LENGTH || mutation.isPending}
          >
            {copyPt.restructureRemove}
          </Button>
        </RecordDialogFooter>
      </form>
    </RecordDialog>
  );
}
