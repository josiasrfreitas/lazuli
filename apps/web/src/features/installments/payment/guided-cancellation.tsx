"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import { RotateCcw } from "lucide-react";
import { PaymentReversalDialog } from "~/features/students/profile/payment-reversal-dialog";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import type { PaymentFormState } from "./logic";
import { isLocked, type GuidedReceipt, type PaymentLine } from "./payment-lines";
import { PlainButton } from "./payment-parts";
import styles from "./payment.module.css";

/** One press away from each receipt to cancel, with its amount already filled in. */
export function CancelReceipts({
  studentId,
  receipts,
  disabled,
  onClosed,
}: {
  studentId: string | undefined;
  receipts: readonly GuidedReceipt[];
  disabled: boolean;
  /** The pressed button may be gone by then: say where the focus goes. */
  onClosed: () => void;
}): ReactElement | null {
  const [receipt, setReceipt] = useState<GuidedReceipt | null>(null);
  if (!studentId || (receipts.length === 0 && !receipt)) return null;
  return (
    <div className={styles.laterFacts}>
      {receipts.map((row) => (
        <PlainButton
          key={row.paymentAllocationId}
          disabled={disabled}
          onClick={() => setReceipt(row)}
        >
          <RotateCcw aria-hidden />{" "}
          {formatMessage(
            copyPt.formatPayCancelReceipt,
            money(row.amountCents),
            formatDateOnlyBR(row.date),
          )}
        </PlainButton>
      ))}
      {receipt && (
        <PaymentReversalDialog
          studentId={studentId}
          asked={receipt}
          onClose={() => {
            setReceipt(null);
            globalThis.setTimeout(onClosed);
          }}
        />
      )}
    </div>
  );
}

/** The receipts the refusal asks to cancel; closing goes back to the amount to check. */
export function GuidedCancellation({
  line,
  state,
}: {
  line: PaymentLine;
  state: PaymentFormState;
}): ReactElement | null {
  return (
    <CancelReceipts
      studentId={line.row.beneficiaries[0]?.studentId}
      receipts={line.toCancel}
      disabled={isLocked(state) || state.loading}
      onClosed={() =>
        document
          .querySelector<HTMLInputElement>(`input[name="received-${line.row.installmentId}"]`)
          ?.focus({ preventScroll: true })
      }
    />
  );
}
