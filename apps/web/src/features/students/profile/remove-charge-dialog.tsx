"use client";
import { useState, type FormEvent, type ReactElement } from "react";
import { Field, Label, Textarea, toastManager } from "@lazuli/ui";
import type { FinanceInstallmentRow } from "@lazuli/validators";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import copyPt from "../../../i18n/pt";
import { ChargeFormFooter } from "./charge-form-parts";
import type { ChargeEdit } from "./charge-rules";
import { RecordDialog, RecordDialogBody } from "./record-dialog";
import { useCommandId } from "./use-command-id";
import { useContractChange } from "./use-contract-change";
import styles from "./charge-form.module.css";

const FORM_ID = "remove-charge";
/** What the server asks of the reason. */
const MIN_REASON = 3;
const MAX_REASON = 2000;

type Props = {
  row: FinanceInstallmentRow;
  name: string;
  removal: ChargeEdit;
  onClose: () => void;
};

/** Takes one charge out of the list. Nothing is erased: the history keeps who, when and why. */
export function RemoveChargeDialog(props: Props): ReactElement {
  const { row, name, removal } = props;
  const remove = useRemoval(props);
  const [reason, setReason] = useState("");
  const installment = removal.kind === "installment";
  const missing = !installment && reason.trim().length < MIN_REASON;
  function submit(event: FormEvent): void {
    event.preventDefault();
    if (!missing && !remove.pending) remove.run(reason.trim());
  }
  return (
    <RecordDialog
      open
      title={installment ? copyPt.removeInstallment : copyPt.removeCharge}
      description={installment ? copyPt.removeChargeOne : copyPt.removeChargeAll}
      onClose={() => {
        if (!remove.pending) props.onClose();
      }}
    >
      <RecordDialogBody>
        <form id={FORM_ID} noValidate onSubmit={submit} className={styles.stack}>
          <p className="text-sm">
            {name} · {formatDateOnlyBR(row.dueDate)} · {money(row.originalAmountCents)}
          </p>
          {!installment && (
            <Field>
              <Label htmlFor="remove-charge-reason">{copyPt.reason}</Label>
              <Textarea
                id="remove-charge-reason"
                name="remove-charge-reason"
                size="sm"
                rows={2}
                autoComplete="off"
                maxLength={MAX_REASON}
                value={reason}
                disabled={remove.pending}
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
          )}
        </form>
      </RecordDialogBody>
      <ChargeFormFooter
        formId={FORM_ID}
        submitVariant="destructive"
        submitLabel={copyPt.delete}
        pending={remove.pending}
        error={remove.error}
        disabled={missing}
      />
    </RecordDialog>
  );
}

function useRemoval({ row, removal, onClose }: Props): {
  run: (reason: string) => void;
  pending: boolean;
  error: string | undefined;
} {
  const utils = trpc.useUtils();
  const [commandId] = useState(() => crypto.randomUUID());
  const onSuccess = async (): Promise<void> => {
    await Promise.all([
      utils.finance.invalidate(),
      utils.students.invalidate(),
      utils.dashboard.invalidate(),
    ]);
    toastManager.add({ title: copyPt.chargeRemoved, type: "success" });
    onClose();
  };
  const cancel = trpc.finance.cancelCharge.useMutation({ onSuccess });
  const feeCommandId = useCommandId();
  const fee = trpc.finance.setContractEnrollmentFee.useMutation({ onSuccess });
  const change = useContractChange(removal.kind === "order" ? "" : removal.contractId, {
    base: null,
    saved: copyPt.chargeRemoved,
    onSaved: onClose,
  });
  async function removeInstallment(): Promise<void> {
    const review = await change.prepare({
      operations: [{ type: "REMOVE", installmentId: row.installmentId }],
    });
    if (review) change.save(review, "");
  }
  return {
    pending: cancel.isPending || fee.isPending || change.pending,
    error: cancel.error?.message ?? fee.error?.message ?? change.error,
    run: (reason) => {
      if (removal.kind === "installment") void removeInstallment();
      else if (removal.kind === "fee") {
        const change = {
          contractId: removal.contractId,
          fee: null,
          seen: { amountCents: row.originalAmountCents, dueDate: row.dueDate },
          reason,
        };
        fee.mutate({ ...change, commandId: feeCommandId(change) });
      } else cancel.mutate({ orderId: row.orderId, reason, commandId });
    },
  };
}
