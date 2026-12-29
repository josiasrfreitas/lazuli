"use client";
import type { ReactElement, ReactNode } from "react";
import {
  enrollmentOf,
  lastHeld,
  statementOf,
  type Account,
  type StatementRow,
} from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { forgivenTitle, ownTitle } from "./discount-title";
import { discountReason } from "./reason";
import { RefundFacts } from "./refund-facts";
import { ReceiptProofs } from "./receipt-proofs";
import { useLedger, useStore } from "./store";
import { ROW_LABEL } from "./texts";
import styles from "./panel.module.css";

type Payment = StudentLedger["details"]["payments"][string];
type Returning = Payment["returned"][number];
type Returned = Pick<Returning, "on" | "cents"> & Partial<Returning>;
/** Opens the way to take one refund off by itself. */
export type UndoRefund = (refund: { id: string; receiptId: string }) => void;
type Came = { id: string; on: string; method: string | null; cents: number; returned: Returned[] };
type Kind = Exclude<StatementRow["kind"], "received" | "returned">;
const FIRST = new Set<StatementRow["kind"]>(["agreed", "discount", "punctual", "credit"]);
const sum = (rows: readonly { cents: number }[]): number =>
  rows.reduce((total, { cents }) => total + cents, 0);
const signed = (cents: number): string => (cents < 0 ? `− ${money(-cents)}` : `+ ${money(cents)}`);

/** Each receipt with all that came in, whatever was given back of it later. */
function cameIn(
  { charge }: Account,
  { rows, payments }: { rows: StatementRow[]; payments: Record<string, Payment> },
): Came[] {
  return charge.receipts.map(({ id, on, method, cents }) => {
    const known = payments[id]?.returned ?? [];
    // One that the panel proposes is still only in the facts.
    const facts = rows
      .filter(({ kind, receiptId }) => kind === "returned" && receiptId === id)
      .map((row) => ({ on: row.on ?? on, cents: row.cents }));
    const returned = sum(known) >= sum(facts) ? known : facts;
    return { id, on, method, cents: cents + sum(returned), returned };
  });
}

/** What the end of the enrollment lets go is no discount that somebody gave. */
function labelOf(kind: Kind, { account, ended }: { account: Account; ended: boolean }): string {
  const usual = ROW_LABEL[kind];
  if (kind === "discount") return ownTitle(account) ?? usual;
  if (kind !== "forgiven") return usual;
  return forgivenTitle(account.charge) ?? (ended ? usual : copyPt.ledgerOneOffDiscount);
}

type Ways = {
  /** The receipt that the panel is about to record. */
  entering?: string | undefined;
  /** Corrects the last receipt, from its own line. Without it, only the sum is told. */
  onFix?: (() => void) | undefined;
  onUndoRefund?: UndoRefund | undefined;
};
type Plain = { kind: Kind; cents: number; label: string };
const line = ({ kind, cents, label }: Plain): ReactElement => (
  <Entry key={kind} label={label}>
    {kind === "agreed" ? money(cents) : signed(cents)}
  </Entry>
);

/** One receipt, with what went back of it. */
function CameLine({
  receipt: { id, on, method, cents, returned },
  isLast,
  entering,
  onFix,
  onUndoRefund,
}: Ways & { receipt: Came; isLast: boolean }): ReactElement {
  const { methods, details } = useLedger();
  const known = methods.find(({ code }) => code === method)?.name;
  const way = known ?? method ?? copyPt.ledgerMethodMissing;
  const told = !onFix && !onUndoRefund;
  // While receiving, what came in and all went back is one line that adds nothing.
  if (told && cents === sum(returned) && returned.length > 0)
    return (
      <Entry label={formatMessage(copyPt.ledgerCameAndWent, date(on), way, money(cents))}>
        {money(0)}
      </Entry>
    );
  return (
    <div className={styles.receipt}>
      <Entry
        label={
          <>
            {id === entering ? `${copyPt.ledgerEntersNow}, ` : ""}
            {`${date(on)}, ${way}`}
          </>
        }
      >
        {signed(-cents)}
      </Entry>
      {onFix ? <Fixing isLast={isLast} onFix={onFix} payment={details.payments[id]} /> : null}
      {returned.map((row, index) => (
        <Entry
          key={row.id ?? index}
          label={
            <>
              {formatMessage(copyPt.ledgerReturnedOn, date(row.on))}
              {row.id && onUndoRefund ? (
                <RefundFacts onUndo={onUndoRefund} receiptId={id} refund={{ ...row, id: row.id }} />
              ) : null}
            </>
          }
        >
          {signed(row.cents)}
        </Entry>
      ))}
    </div>
  );
}

/** Who typed it in, and who paid when it was not the student. */
function Recorded({
  payment: { payerName, thirdPartyName, registeredBy, registeredOn },
}: {
  payment: Payment;
}): ReactElement | null {
  const { studentName } = useStore();
  const isStudent = payerName.trim().toLowerCase() === studentName.trim().toLowerCase();
  const paidBy = thirdPartyName || isStudent ? null : formatMessage(copyPt.ledgerPaidBy, payerName);
  const recorded = registeredBy
    ? formatMessage(copyPt.ledgerRecordedBy, registeredBy, date(registeredOn))
    : null;
  const lines = [paidBy, recorded].filter(Boolean);
  return lines.length > 0 ? (
    <>
      {lines.map((text) => (
        <small className={styles.quiet} key={text}>
          {text}
        </small>
      ))}
    </>
  ) : null;
}

function Fixing({
  isLast,
  payment,
  onFix,
}: {
  isLast: boolean;
  payment: Payment | undefined;
  onFix: () => void;
}): ReactElement {
  return (
    <>
      {payment ? <Recorded payment={payment} /> : null}
      <span className={styles.acts}>
        {isLast ? (
          <button className={styles.link} onClick={onFix} type="button">
            {copyPt.ledgerFix}
          </button>
        ) : null}
        {payment ? <ReceiptProofs payment={payment} /> : null}
      </span>
    </>
  );
}

/**
 * The whole sum of a charge: its price, each receipt with its own amount and what went back beside
 * it, and only then what the delay cost.
 */
export function ChargeStatement({
  account,
  today,
  entering,
  total,
  onFix,
  onUndoRefund,
}: Ways & {
  account: Account;
  today: string;
  total: string;
}): ReactElement {
  const ledger = useLedger();
  const { details } = ledger;
  const { charge } = account;
  const ended = Boolean(enrollmentOf(charge, ledger.enrollments)?.endedOn);
  const given = (charge.settled?.forgiven ?? 0) > 0 ? "forgiven" : "own";
  const reason = discountReason(ledger, { chargeId: charge.id, given });
  const { rows, left } = statementOf(account, today);
  const came = cameIn(account, { rows, payments: details.payments });
  const plain = rows.flatMap(({ kind, cents }) =>
    kind === "received" || kind === "returned"
      ? []
      : [{ kind, cents, label: labelOf(kind, { account, ended }) }],
  );
  const moved = came.flatMap(({ cents, returned }) => [
    { cents: -cents },
    ...returned.map((row) => ({ cents: row.cents })),
  ]);
  // Money above the charge, kept or sent to other ones.
  const extra = left - sum(plain) - sum(moved);
  const last = (lastHeld(account.charge) ?? came.at(-1))?.id;
  return (
    <div className={styles.account}>
      {plain.filter(({ kind }) => FIRST.has(kind)).map((row) => line(row))}
      {came.map((receipt) => (
        <CameLine
          isLast={receipt.id === last}
          key={receipt.id}
          receipt={receipt}
          {...{ entering, onFix, onUndoRefund }}
        />
      ))}
      {extra > 0 ? <Entry label={copyPt.ledgerExcess}>{signed(extra)}</Entry> : null}
      {plain.filter(({ kind }) => !FIRST.has(kind)).map((row) => line(row))}
      {reason ? <small className={styles.quiet}>{reason}</small> : null}
      <Entry label={total} strong>
        {money(left)}
      </Entry>
    </div>
  );
}

function Entry({
  label,
  children,
  strong = false,
}: {
  label: ReactNode;
  children: ReactNode;
  strong?: boolean;
}): ReactElement {
  return (
    <div className={styles.line} data-strong={strong || undefined}>
      <span className={styles.entryLabel}>{label}</span>
      <span>{children}</span>
    </div>
  );
}
