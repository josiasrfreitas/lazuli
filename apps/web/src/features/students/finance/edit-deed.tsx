"use client";
import { useState, type ReactElement } from "react";
import { Button, Checkbox } from "@lazuli/ui";
import {
  editMany,
  isPaid,
  receivedOf,
  sameFacts,
  takeTimeBack,
  type Charge,
  type Kept,
  type LedgerFacts,
  type ManyDeed,
} from "@lazuli/domain/student-ledger";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Choice } from "./inputs";
import { Notice, Panel } from "./panel";
import { ReasonField, reasonGiven, reasonLength, withReason } from "./reason";
import { staysWords } from "./stays";
import { useLedger, useProposal, useStore } from "./store";
import { chargeLabel, plural } from "./texts";
import type { Ledger } from "./use-ledger-saving";
import styles from "./panel.module.css";

export type EditDeed = "cancel" | "remove" | "undo";
const TITLE: Record<EditDeed, string> = {
  cancel: copyPt.ledgerCancelCharge,
  remove: copyPt.delete,
  undo: copyPt.ledgerUndoAgreement,
};
const DID: Record<EditDeed, string> = {
  cancel: copyPt.ledgerDidCancel,
  remove: copyPt.ledgerDidRemove,
  undo: copyPt.ledgerDidUndoAgreement,
};
const DID_SALE = {
  cancel: [copyPt.ledgerDidCancelOne, copyPt.ledgerDidCancelMany],
  remove: [copyPt.ledgerDidRemoveOne, copyPt.ledgerDidRemoveMany],
} as const;
const EFFECT = {
  cancel: [copyPt.ledgerCancelEffect, copyPt.ledgerCancelEffectMany],
  remove: [copyPt.ledgerRemoveEffect, copyPt.ledgerRemoveEffectMany],
} as const;
/** What each one leaves behind, said before it is pressed. */
export function effectOf(deed: "cancel" | "remove", count: number): string {
  return EFFECT[deed][count === 1 ? 0 : 1];
}

/** The newest agreement in force; without its record, nobody can say where the date goes back to. */
export function agreementOf(
  ledger: Ledger,
  charge: Charge,
): Ledger["details"]["agreements"][number] | null {
  return (
    ledger.details.agreements.find(({ chargeId, undone }) => chargeId === charge.id && !undone) ??
    null
  );
}

/** The charges of the same sale, this one too; a tuition is a sale of its own. */
function saleOf({ charges, details }: Ledger, charge: Charge): Charge[] {
  const sale = details.sales[charge.id];
  return sale === undefined ? [charge] : charges.filter(({ id }) => details.sales[id] === sale);
}

type Done = { next: LedgerFacts; kept: Kept[] };
function done(
  ledger: Ledger,
  {
    charge,
    deed,
    ids,
    today,
  }: { charge: Charge; deed: ManyDeed | "undo"; ids: string[]; today: string },
): Done {
  if (deed !== "undo") {
    const { ledger: next, kept } = editMany<LedgerFacts>(ledger, { ids, deed, today });
    return { next, kept };
  }
  const agreement = agreementOf(ledger, charge);
  return {
    next: takeTimeBack<LedgerFacts>(ledger, { charge, back: agreement ?? charge.due }),
    kept: [],
  };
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
  const { save, open, today } = useStore();
  const ledger = useLedger();
  const [reason, setReason] = useState("");
  const [whole, setWhole] = useState(false);
  const [bookKept, setBookKept] = useState(false);
  const sale = deed === "undo" ? [charge] : saleOf(ledger, charge);
  const parts = deed === "cancel" ? sale.filter(({ canceled }) => !canceled) : sale;
  const rows = whole ? parts : [charge];
  const ids = rows.map(({ id }) => id);
  // Only with nothing of the sale left is the book asked about: forgiving one part never takes it.
  const asksBook =
    deed === "cancel" &&
    charge.kind === "MATERIAL" &&
    sale.every((row) => !isPaid(row) && (row.canceled || ids.includes(row.id)));
  let asked: ManyDeed | "undo" = deed === "undo" ? deed : { do: deed };
  if (deed === "cancel" && asksBook && bookKept) asked = { do: deed, bookKept };
  const { next, kept } = done(ledger, { charge, deed: asked, ids, today });
  const changed = !sameFacts(next.charges, ledger.charges);
  useProposal(changed ? next : null);
  const length = changed ? reasonLength(deed, { ledger, rows }) : 0;
  const label = chargeLabel(charge);
  const back = deed === "undo" ? agreementOf(ledger, charge)?.previousDue : undefined;
  const received = rows.reduce((sum, row) => sum + receivedOf(row), 0);
  const reached = rows.length - kept.length;
  const text =
    whole && deed !== "undo" && reached > 1
      ? plural(reached, DID_SALE[deed])
      : formatMessage(DID[deed], label);
  return (
    <Panel
      action={TITLE[deed]}
      aside={
        <Button onClick={onBack} size="sm" type="button" variant="ghost">
          {copyPt.back2}
        </Button>
      }
      note={label}
      onSubmit={() =>
        save(next, withReason(text, reason), () =>
          deed === "remove"
            ? open({ kind: "home" })
            : open({ kind: "charge", id: charge.id, tab: "edit" }),
        )
      }
      ready={changed && reasonGiven(reason, length)}
      saves
      sentence={changed ? copyPt.ledgerInPencil : ""}
      title={TITLE[deed]}
      tone={deed === "remove" ? "destructive" : "primary"}
    >
      {parts.length > 1 ? (
        <Choice
          label={copyPt.ledgerAppliesTo}
          onChange={(value) => setWhole(value === "whole")}
          options={[
            { id: "one", label: copyPt.scheduleOnlyThis },
            { id: "whole", label: formatMessage(copyPt.ledgerSaleWhole, parts.length) },
          ]}
          value={whole ? "whole" : "one"}
        />
      ) : null}
      {deed !== "undo" && reached > 0 ? (
        <p className={styles.ask}>{effectOf(deed, reached)}</p>
      ) : null}
      {back ? (
        <p className={styles.ask}>{formatMessage(copyPt.ledgerDueGoesBack, date(back))}</p>
      ) : null}
      {asksBook ? (
        <label className={styles.check}>
          <Checkbox checked={bookKept} onCheckedChange={setBookKept} />
          <span>
            {copyPt.ledgerStudentKeepsBook}
            <span className={styles.quiet}> {copyPt.ledgerBookGoesBack}</span>
          </span>
        </label>
      ) : null}
      {deed === "remove" && received > 0 ? (
        <Notice>{formatMessage(copyPt.ledgerRemovesReceiptToo, money(received))}</Notice>
      ) : null}
      {deed === "cancel" && kept.length > 0 ? (
        <Notice>
          {rows.length === 1
            ? formatMessage(copyPt.ledgerStaysActive, money(received))
            : staysWords(kept, "same")}
        </Notice>
      ) : null}
      {length > 0 ? <ReasonField autoFocus onChange={setReason} value={reason} /> : null}
    </Panel>
  );
}
