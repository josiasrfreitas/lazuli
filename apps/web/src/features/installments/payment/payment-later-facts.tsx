"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import { Undo2 } from "lucide-react";
import { UndoTreatmentDialog } from "~/features/financial-treatments/undo-treatment-dialog";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import type { PaymentFormState } from "./logic";
import { isLocked, type PaymentLine } from "./payment-lines";
import { PlainButton } from "./payment-parts";
import styles from "./payment.module.css";

/** Only when it differs from what the quote already says is left. */
function stillOwedText({ later, quote, invalid }: PaymentLine): string | null {
  if (!later || !quote || invalid || later.balanceCents === quote.remainingCents) return null;
  return formatMessage(copyPt.formatPayStillOwedLater, money(later.balanceCents));
}

/** What the books hold after the payment date, and the way out when it should not be there. */
export function LaterFacts({
  line,
  state,
}: {
  line: PaymentLine;
  state: PaymentFormState;
}): ReactElement | null {
  const [undoing, setUndoing] = useState(false);
  const { agreementDate, quote } = line;
  const id = line.row.installmentId;
  const stillOwed = stillOwedText(line);
  if (!agreementDate && !stillOwed) return null;
  const agreed = agreementDate ? formatDateOnlyBR(agreementDate) : "";
  return (
    <div className={styles.laterFacts}>
      {quote && (
        <p>
          {[agreementDate && formatMessage(copyPt.formatPayBeforeAgreement, agreed), stillOwed]
            .filter(Boolean)
            .join(" ")}
        </p>
      )}
      {agreementDate && (
        <PlainButton disabled={isLocked(state)} onClick={() => setUndoing(true)}>
          <Undo2 aria-hidden /> {formatMessage(copyPt.formatUndoTreatmentFrom, agreed)}
        </PlainButton>
      )}
      {undoing && (
        <UndoTreatmentDialog
          installmentId={id}
          studentId={line.row.beneficiaries[0]?.studentId}
          onClose={() => setUndoing(false)}
          onUndone={(dueDate) => {
            if (dueDate) state.dispatch({ type: "dueDate", id, value: dueDate });
          }}
        />
      )}
    </div>
  );
}
