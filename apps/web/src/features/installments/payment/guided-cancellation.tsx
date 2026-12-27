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

/** The receipts the refusal asks to cancel, one press away, with the amount it asks for. */
export function GuidedCancellation({
  line,
  state,
}: {
  line: PaymentLine;
  state: PaymentFormState;
}): ReactElement | null {
  const [receipt, setReceipt] = useState<GuidedReceipt | null>(null);
  const studentId = line.row.beneficiaries[0]?.studentId;
  if (!studentId || (line.toCancel.length === 0 && !receipt)) return null;
  return (
    <div className={styles.laterFacts}>
      {line.toCancel.map((row) => (
        <PlainButton
          key={row.paymentAllocationId}
          disabled={isLocked(state) || state.loading}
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
            // The pressed button may be gone; the amount is what to check next.
            globalThis.setTimeout(() =>
              document
                .querySelector<HTMLInputElement>(`input[name="received-${line.row.installmentId}"]`)
                ?.focus({ preventScroll: true }),
            );
          }}
        />
      )}
    </div>
  );
}
