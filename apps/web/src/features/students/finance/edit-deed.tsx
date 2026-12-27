"use client";
import { useState, type ReactElement } from "react";
import { Button } from "@lazuli/ui";
import {
  isPaid,
  receivedOf,
  resettleCredits,
  takeTimeBack,
  withoutCreditsFrom,
  type Charge,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Notice, Panel } from "./panel";
import { ReasonField, reasonGiven, reasonLength, withReason } from "./reason";
import { useLedger, useProposal, useStore } from "./store";
import { chargeLabel } from "./texts";
import type { Ledger } from "./use-ledger-saving";

export type EditDeed = "cancel" | "remove" | "undo";
const TITLE: Record<EditDeed, string> = {
  cancel: copyPt.ledgerCancelCharge,
  remove: copyPt.ledgerRemove,
  undo: copyPt.ledgerUndoAgreement,
};
const DID: Record<EditDeed, string> = {
  cancel: copyPt.ledgerDidCancel,
  remove: copyPt.ledgerDidRemove,
  undo: copyPt.ledgerDidUndoAgreement,
};

/** The date the newest agreement replaced; without its record, nobody can say where to go back. */
export function dueBefore(ledger: Ledger, charge: Charge): string | null {
  const given = ledger.details.agreements.find(
    ({ chargeId, undone }) => chargeId === charge.id && !undone,
  );
  return given?.previousDue ?? null;
}

/** Money that was reserved here is never lost with the charge: it goes to the next one. */
function settle(ledger: LedgerFacts, charge: Charge, charges: Charge[]): LedgerFacts {
  const after = { ...ledger, charges };
  return charge.enrollmentId
    ? resettleCredits<LedgerFacts>(ledger, after, charge.enrollmentId).ledger
    : after;
}
export function reactivated(ledger: LedgerFacts, charge: Charge): LedgerFacts {
  const charges = ledger.charges.map((row) =>
    row.id === charge.id ? { ...row, canceled: false } : row,
  );
  return settle(ledger, charge, charges);
}
export function removed(ledger: LedgerFacts, charge: Charge): LedgerFacts {
  const charges = ledger.charges.filter(({ id }) => id !== charge.id);
  return withoutCreditsFrom(settle(ledger, charge, charges), charge.id);
}
function done(ledger: Ledger, charge: Charge, deed: EditDeed): LedgerFacts {
  if (deed === "remove") return removed(ledger, charge);
  if (deed === "undo") return takeTimeBack(ledger, charge, dueBefore(ledger, charge) ?? charge.due);
  const charges = ledger.charges.map((row) =>
    row.id === charge.id ? { ...row, canceled: true } : row,
  );
  return settle(ledger, charge, charges);
}

/** A deed that cannot go by itself: the list shows its result while the reason is written. */
export function DeedPanel({
  charge,
  deed,
  onBack,
}: {
  charge: Charge;
  deed: EditDeed;
  onBack: () => void;
}): ReactElement {
  const { save, open } = useStore();
  const ledger = useLedger();
  const [reason, setReason] = useState("");
  const next = done(ledger, charge, deed);
  useProposal(next);
  const length = reasonLength(deed, { ledger, rows: [charge] });
  const label = chargeLabel(charge);
  const back = deed === "undo" ? dueBefore(ledger, charge) : null;
  return (
    <Panel
      action={TITLE[deed]}
      aside={
        <Button onClick={onBack} size="sm" type="button" variant="ghost">
          {copyPt.ledgerGoBackToEdit}
        </Button>
      }
      note={label}
      onSubmit={() =>
        save(next, withReason(formatMessage(DID[deed], label), reason), () =>
          deed === "remove"
            ? open({ kind: "home" })
            : open({ kind: "charge", id: charge.id, tab: "edit" }),
        )
      }
      ready={reasonGiven(reason, length)}
      sentence={back ? formatMessage(copyPt.ledgerDueGoesBack, date(back)) : copyPt.ledgerInPencil}
      title={TITLE[deed]}
      tone={deed === "remove" ? "destructive" : "primary"}
    >
      {deed === "remove" && isPaid(charge) ? (
        <Notice>{formatMessage(copyPt.ledgerRemovesReceipt, money(receivedOf(charge)))}</Notice>
      ) : null}
      {length > 0 ? <ReasonField autoFocus onChange={setReason} value={reason} /> : null}
    </Panel>
  );
}
