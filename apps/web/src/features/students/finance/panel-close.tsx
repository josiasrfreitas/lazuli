"use client";
import { useState, type ReactElement } from "react";
import { Button } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import {
  baseOf,
  closeEnrollment,
  isPaid,
  removeEnrollment,
  unpaidAround,
  type Charge,
  type LedgerEnrollment,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Choice, DateBox, Field, Money } from "./inputs";
import { Panel } from "./panel";
import { useLedger, useNewIds, useProposal, useStore } from "./store";
import { chargeLabel, enrollmentTitle, plural } from "./texts";
import styles from "./panel.module.css";

type Reason = "finished" | "left" | "paused" | "wrong";
const REASONS: { id: Reason; label: string }[] = [
  { id: "left", label: copyPt.ledgerReasonLeft },
  { id: "paused", label: copyPt.ledgerReasonPaused },
  { id: "finished", label: copyPt.ledgerReasonFinished },
  { id: "wrong", label: copyPt.ledgerReasonWrong },
];
const FATES = [
  { id: "cancel", label: copyPt.ledgerCancel },
  { id: "keep", label: copyPt.ledgerKeepOpen },
] as const;
type Fate = (typeof FATES)[number]["id"];

/** Where the money paid above goes when its installment is cancelled. */
function creditWords(credit: ReturnType<typeof closeEnrollment>["credit"]): string[] {
  return [
    ...credit.used.map(({ charge, cents }) =>
      formatMessage(copyPt.ledgerCreditTaken, money(cents), chargeLabel(charge).toLowerCase()),
    ),
    ...(credit.left > 0 ? [formatMessage(copyPt.ledgerCreditLeft, money(credit.left))] : []),
  ];
}

export function ClosePanel({ enrollment }: { enrollment: LedgerEnrollment }): ReactElement {
  const { save, open, today } = useStore();
  const ledger = useLedger();
  const newId = useNewIds();
  const [reason, setReason] = useState<Reason>("left");
  const [on, setOn] = useState(today);
  const [overdue, setOverdue] = useState<Fate>("keep");
  const [coming, setComing] = useState<Fate>("cancel");
  const [fee, setFee] = useState<number | null>(null);
  const wrong = reason === "wrong";
  const closed = closeEnrollment<LedgerFacts>(ledger, {
    enrollmentId: enrollment.id,
    on,
    overdue,
    coming,
    fee: fee ? { id: newId(0), cents: fee, description: copyPt.ledgerLeavingFee } : null,
  });
  const next = wrong
    ? removeEnrollment<LedgerFacts>(ledger, { enrollmentId: enrollment.id })
    : closed.ledger;
  useProposal(next);
  const title = enrollmentTitle(enrollment);
  const unpaid = unpaidAround(ledger.charges, enrollment.id, on);
  // What is really owed, with any credit already taken off.
  const sum = (rows: Charge[]): string =>
    money(rows.reduce((total, row) => total + baseOf(row, enrollment), 0));
  const receipts = ledger.charges.filter(
    (row) => row.enrollmentId === enrollment.id && isPaid(row),
  ).length;
  const label = REASONS.find(({ id }) => id === reason)?.label ?? "";
  return (
    <Panel
      action={wrong ? copyPt.ledgerRemoveEnrollment : copyPt.ledgerCloseEnrollment}
      note={title}
      onSubmit={() =>
        save(
          next,
          wrong
            ? formatMessage(copyPt.ledgerDidRemoveEnrollment, title)
            : formatMessage(copyPt.ledgerDidClose, title, label.toLowerCase()),
          () => open({ kind: "home" }),
        )
      }
      sentence={
        wrong
          ? plural(receipts, [copyPt.ledgerReceiptStaysOne, copyPt.ledgerReceiptStaysMany])
          : [
              plural(closed.canceled, [copyPt.ledgerCanceledOne, copyPt.ledgerCanceledMany]),
              ...creditWords(closed.credit),
            ].join(" ")
      }
      title={copyPt.ledgerClose}
      tone="destructive"
    >
      <Choice
        label={copyPt.ledgerWhatHappened}
        onChange={setReason}
        options={REASONS}
        value={reason}
        wrap
      />
      {wrong ? (
        <Instead enrollmentId={enrollment.id} />
      ) : (
        <>
          <div className={styles.grid}>
            <Field label={copyPt.ledgerDay}>
              {(id) => (
                <DateBox
                  id={id}
                  onCommit={(iso) => {
                    if (iso) setOn(iso);
                  }}
                  value={on}
                />
              )}
            </Field>
            <Field label={copyPt.ledgerLeavingFee}>
              {(id) => (
                <Money
                  id={id}
                  of={enrollment.monthly}
                  onChange={setFee}
                  placeholder={copyPt.ledgerNoFee}
                  value={fee}
                />
              )}
            </Field>
          </div>
          {unpaid.overdue.length > 0 ? (
            <Choice
              label={plural(
                unpaid.overdue.length,
                [copyPt.ledgerOverdueOne, copyPt.ledgerOverdueMany],
                sum(unpaid.overdue),
              )}
              onChange={setOverdue}
              options={FATES}
              value={overdue}
            />
          ) : null}
          {unpaid.coming.length > 0 ? (
            <Choice
              label={formatMessage(copyPt.ledgerComing, unpaid.coming.length, sum(unpaid.coming))}
              onChange={setComing}
              options={FATES}
              value={coming}
            />
          ) : null}
        </>
      )}
    </Panel>
  );
}

function Instead({ enrollmentId }: { enrollmentId: string }): ReactElement {
  const { openSheet } = useStore();
  return (
    <div className={styles.enter}>
      <p className={styles.quiet}>{copyPt.ledgerWrongNote}</p>
      <Button
        onClick={() => openSheet({ mode: "fix", enrollmentId })}
        size="sm"
        type="button"
        variant="secondary"
      >
        {copyPt.ledgerFixInstead}
      </Button>
    </div>
  );
}
