"use client";
import { useState, type ReactElement } from "react";
import dynamic from "next/dynamic";
import { flipChange } from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { withReason } from "./reason";
import { useLedger } from "./store";
import { chargeLabel, plural } from "./texts";
import type { Ledger } from "./use-ledger-saving";
import styles from "./panel.module.css";

const UndoTreatmentDialog = dynamic(() =>
  import("~/features/financial-treatments/undo-treatment-dialog").then(
    (module) => module.UndoTreatmentDialog,
  ),
);
type Agreement = StudentLedger["details"]["agreements"][number];
type Change = StudentLedger["changes"][number];
/** Made on another screen, for one charge or several at once. */
export type Negotiation = { id: string; at: string; undone: boolean; rows: Agreement[] };

/** Newest first. */
export function negotiationsOf({ details }: Pick<Ledger, "details">): Negotiation[] {
  const groups = new Map<string, Agreement[]>();
  for (const row of details.agreements)
    if (row.negotiation) groups.set(row.negotiation, [...(groups.get(row.negotiation) ?? []), row]);
  return [...groups]
    .map(([id, rows]) => ({
      id,
      at: rows[0]!.at,
      undone: rows.every(({ undone }) => undone),
      rows,
    }))
    .toSorted((left, right) => right.at.localeCompare(left.at));
}

function subject(ledger: Ledger, { rows }: Negotiation): string {
  const charge = ledger.charges.find(({ id }) => id === rows[0]!.chargeId);
  if (rows.length === 1 && charge) return chargeLabel(charge, ledger).toLowerCase();
  return plural(rows.length, [copyPt.blocksInstallment, copyPt.formatInstallments]);
}
export const negotiationWords = (ledger: Ledger, negotiation: Negotiation): string =>
  withReason(
    formatMessage(copyPt.ledgerNegotiated, subject(ledger, negotiation)),
    negotiation.rows[0]!.reason,
  );

/** What was given: another date, late fee and interest given up, or both. */
function givenWords({ previousDue, newDue, reductionCents }: Agreement): string {
  const due =
    newDue &&
    formatMessage(copyPt.ledgerBeforeAfter, copyPt.dueDate, date(previousDue), date(newDue));
  const fees = reductionCents > 0 && formatMessage(copyPt.ledgerFeesGivenUp, money(reductionCents));
  return [due, fees].filter(Boolean).join("; ");
}

/**
 * Whether undoing this change alone cannot reach a charge because it was negotiated afterwards,
 * over what the change left.
 */
export function negotiatedAfter(ledger: Ledger, change: Change): boolean {
  const flipped = flipChange(ledger, change.id).changes.find(({ id }) => id === change.id);
  const reached = new Set(flipped?.charges.map(({ id }) => id));
  return change.charges.some(
    ({ id }) =>
      !reached.has(id) &&
      ledger.details.agreements.some(
        (row) => row.chargeId === id && row.negotiation && !row.undone && row.at > change.at,
      ),
  );
}

/** Only the newest agreement in force on a charge can be undone; the others stand under it. */
const isOnTop = ({ details }: Ledger, { id, chargeId, at, undone }: Agreement): boolean =>
  !undone &&
  !details.agreements.some(
    (row) => row.chargeId === chargeId && !row.undone && row.id !== id && row.at > at,
  );

/** Undoes it by the way every other screen does, which asks why. */
export function UndoNegotiation({
  chargeId,
  onClose,
}: {
  chargeId: string;
  onClose: () => void;
}): ReactElement {
  const { studentId } = useLedger();
  return <UndoTreatmentDialog installmentId={chargeId} onClose={onClose} studentId={studentId} />;
}

/** They are no change of this list, so each is undone by itself. */
export function Negotiations({ rows }: { rows: Negotiation[] }): ReactElement {
  const ledger = useLedger();
  const [undoing, setUndoing] = useState<string | null>(null);
  return (
    <>
      {rows.map((negotiation) => (
        <div
          className={styles.entry}
          data-undone={negotiation.undone || undefined}
          key={negotiation.id}
        >
          <p>{negotiationWords(ledger, negotiation)}</p>
          {negotiation.rows.map((row) => {
            const charge = ledger.charges.find(({ id }) => id === row.chargeId);
            const several = negotiation.rows.length > 1 && charge;
            return (
              <div key={row.id}>
                <ul className={styles.values}>
                  <li>
                    {several ? `${chargeLabel(charge, ledger)}, ` : ""}
                    {several ? givenWords(row).toLowerCase() : givenWords(row)}
                  </li>
                </ul>
                <div className={styles.back}>
                  {row.undone ? <span>{copyPt.ledgerNegotiationUndone}</span> : null}
                  {isOnTop(ledger, row) ? (
                    <button
                      className={styles.link}
                      onClick={() => setUndoing(row.chargeId)}
                      type="button"
                    >
                      {copyPt.undoTreatment}
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ))}
      {undoing ? <UndoNegotiation chargeId={undoing} onClose={() => setUndoing(null)} /> : null}
    </>
  );
}
