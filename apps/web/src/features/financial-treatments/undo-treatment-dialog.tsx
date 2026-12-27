"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useState, type FormEvent, type ReactElement } from "react";
import { Undo2 } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import { financialTreatmentUndoSchema } from "@lazuli/validators";
import { Button, InlineSkeleton, toastManager } from "@lazuli/ui";
import { CancelReceipts } from "~/features/installments/payment/guided-cancellation";
import { originLabel } from "~/features/installments/view-model";
import { NarrativeField, TaskDialog, useValidation } from "~/features/shared/task-form";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { trpc } from "~/lib/trpc";

type Agreement = NonNullable<RouterOutputs["finance"]["treatmentUndoOptions"]>;
type UndoProps = {
  installmentId: string;
  /** Whose receipts can be cancelled from here; without a student there is no way to them. */
  studentId: string | undefined;
  onClose: () => void;
  /** With the due date that is valid again, when the negotiation had moved it. */
  onUndone?: ((dueDate: string | null) => void) | undefined;
};
const FORM_ID = "undo-treatment";
const REASON_ID = "undo-treatment-reason";
const REFUSALS = new Set(["BAD_REQUEST", "CONFLICT", "FORBIDDEN", "NOT_FOUND"]);

/** Undoes the negotiation in force on one installment, wherever it is shown. */
export function UndoTreatmentDialog({
  installmentId,
  studentId,
  onClose,
  onUndone,
}: UndoProps): ReactElement {
  const options = trpc.finance.treatmentUndoOptions.useQuery({ installmentId }, { staleTime: 0 });
  // The dialog keeps what it opened with: undoing it empties the answer before closing.
  const agreement = options.data;
  const [reason, setReason] = useState("");
  const validation = useValidation();
  const undo = useUndo({ agreement, onClose, onUndone });
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    // Opened from the payment form, the event would reach that form too.
    event.stopPropagation();
    if (!agreement || agreement.blocker || undo.pending) return;
    const values = validation.validate(financialTreatmentUndoSchema, {
      agreementId: agreement.id,
      reason,
    });
    if (values) undo.send(values);
  };
  return (
    <TaskDialog
      title={copyPt.undoTreatment}
      description={agreement ? describeAgreement(agreement) : copyPt.undoTreatmentDescription}
      formId={FORM_ID}
      firstField={REASON_ID}
      submitLabel={copyPt.undoTreatment}
      pendingLabel={copyPt.undoTerminationPending}
      submitIcon={<Undo2 aria-hidden="true" />}
      submitDisabled={!agreement || agreement.blocker !== null || options.isFetching}
      pending={undo.pending}
      onClose={onClose}
      bodyRef={validation.body}
    >
      <form id={FORM_ID} noValidate className="grid gap-4 pt-4" onSubmit={submit}>
        <UndoStatus
          pending={options.isPending}
          failed={options.isError}
          missing={agreement === null}
          onRetry={() => void options.refetch()}
        />
        {agreement && (
          <UndoBlocker agreement={agreement} studentId={studentId} busy={options.isFetching} />
        )}
        {agreement && !agreement.blocker && (
          <>
            <UndoEffect agreement={agreement} />
            <NarrativeField
              name={REASON_ID}
              label={copyPt.reason}
              placeholder={copyPt.undoTreatmentReasonExample}
              value={reason}
              onChange={(value) => {
                setReason(value);
                validation.clear("reason");
              }}
              error={validation.errors.reason}
            />
          </>
        )}
        <UndoFailure message={agreement?.blocker ? undefined : undo.error} />
      </form>
    </TaskDialog>
  );
}

/** Why it cannot be undone yet, and the way to each receipt that has to go first. */
function UndoBlocker({
  agreement,
  studentId,
  busy,
}: {
  agreement: Agreement;
  studentId: string | undefined;
  busy: boolean;
}): ReactElement {
  return (
    <>
      {agreement.blocker && <p role="alert">{agreement.blocker}</p>}
      <CancelReceipts
        studentId={studentId}
        receipts={agreement.receiptsToCancel}
        disabled={busy}
        onClosed={() => document.querySelector<HTMLElement>(`#${REASON_ID}`)?.focus()}
      />
    </>
  );
}

function useUndo({
  agreement,
  onClose,
  onUndone,
}: Pick<UndoProps, "onClose" | "onUndone"> & { agreement: Agreement | null | undefined }): {
  pending: boolean;
  error: string | undefined;
  send: (values: { agreementId: string; reason: string }) => void;
} {
  const utils = trpc.useUtils();
  const mutation = trpc.finance.undoTreatment.useMutation({
    onSuccess: () => {
      toastManager.add({ title: copyPt.undoTreatmentDone, type: "success" });
      onUndone?.(agreement?.newDueDate ? agreement.previousDueDate : null);
      onClose();
      void Promise.all([
        utils.finance.invalidate(),
        utils.students.list.invalidate(),
        utils.activity.invalidate(),
      ]);
    },
    onError: (failure) => {
      // Something changed since it was read, such as a payment: show the reason up to date.
      if (REFUSALS.has(failure.data?.code ?? ""))
        void utils.finance.treatmentUndoOptions.invalidate();
    },
  });
  const { error } = mutation;
  const lostAnswer = error && !REFUSALS.has(error.data?.code ?? "");
  return {
    pending: mutation.isPending,
    // Repeating is safe: the server recognizes a negotiation that was already undone.
    error: lostAnswer ? copyPt.undoTreatmentUncertain : error?.message,
    send: (values) => mutation.mutate(values),
  };
}

function describeAgreement(agreement: Agreement): string {
  return formatMessage(
    copyPt.formatUndoTreatmentOf,
    originLabel(agreement.origin),
    agreement.sequenceNumber,
    date(agreement.effectiveDate),
    agreement.actorName,
  );
}

function UndoFailure({ message }: { message: string | undefined }): ReactElement | null {
  if (!message) return null;
  return (
    <p role="alert" className="text-destructive">
      {message}
    </p>
  );
}

function UndoStatus({
  pending,
  failed,
  missing,
  onRetry,
}: {
  pending: boolean;
  failed: boolean;
  missing: boolean;
  onRetry: () => void;
}): ReactElement | null {
  if (pending)
    return (
      <div role="status" aria-label={copyPt.loadingTreatatives} className="grid gap-3">
        <InlineSkeleton className="h-4 w-64 max-w-full" />
        <InlineSkeleton className="h-16 w-full" />
      </div>
    );
  if (failed)
    return (
      <div role="alert">
        {copyPt.couldNotLoadTreatises}{" "}
        <Button type="button" variant="link" size="inline" onClick={onRetry}>
          {copyPt.tryAgain2}
        </Button>
      </div>
    );
  return missing ? <p role="status">{copyPt.undoTreatmentMissing}</p> : null;
}

function UndoEffect({ agreement }: { agreement: Agreement }): ReactElement {
  return (
    <ul className="grid gap-1">
      {agreement.newDueDate && (
        <li>
          {formatMessage(
            copyPt.formatUndoTreatmentDueDate,
            date(agreement.newDueDate),
            date(agreement.previousDueDate),
          )}
        </li>
      )}
      {agreement.reductionCents > 0 && (
        <li>{formatMessage(copyPt.formatUndoTreatmentCharges, money(agreement.reductionCents))}</li>
      )}
      <li className="text-muted-foreground">{copyPt.undoTreatmentKeepsHistory}</li>
    </ul>
  );
}
