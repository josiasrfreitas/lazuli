"use client";
import type { ReactElement, ReactNode } from "react";
import {
  lastHeld,
  statementOf,
  type Account,
  type StatementRow,
} from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { RefundFacts } from "./refund-facts";
import { ReceiptProofs } from "./receipt-proofs";
import { useLedger } from "./store";
import styles from "./panel.module.css";

type Payment = StudentLedger["details"]["payments"][string];
type Recorded = Payment["returned"][number];
type Returned = Pick<Recorded, "on" | "cents"> & Partial<Recorded>;
/** Opens the way to take one refund off by itself. */
export type UndoRefund = (refund: { id: string; receiptId: string }) => void;
type Came = { id: string; on: string; method: string | null; cents: number; returned: Returned[] };
type Kind = Exclude<StatementRow["kind"], "received" | "returned">;
const LABEL: Record<Kind, string> = {
  agreed: copyPt.agreed,
  discount: copyPt.ledgerDiscountRow,
  punctual: copyPt.ledgerPunctualityTerm,
  credit: copyPt.ledgerCredit,
  lateFee: copyPt.payLateFee,
  interest: copyPt.interestCharges,
  forgiven: copyPt.ledgerForgiven,
  canceled: copyPt.cancelledFeminine,
};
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
}: {
  account: Account;
  today: string;
  /** The receipt that the panel is about to record. */
  entering?: string | undefined;
  total: string;
  /** Corrects the last receipt, from its own line. Without it, only the sum is told. */
  onFix?: () => void;
  onUndoRefund?: UndoRefund | undefined;
}): ReactElement {
  const { methods, details } = useLedger();
  const { rows, left } = statementOf(account, today);
  const came = cameIn(account, { rows, payments: details.payments });
  const plain = rows.flatMap(({ kind, cents }) =>
    kind === "received" || kind === "returned" ? [] : [{ kind, cents }],
  );
  const moved = came.flatMap(({ cents, returned }) => [
    { cents: -cents },
    ...returned.map((row) => ({ cents: row.cents })),
  ]);
  // Money above the charge, kept or sent to other ones.
  const extra = left - sum(plain) - sum(moved);
  const last = (lastHeld(account.charge) ?? came.at(-1))?.id;
  const line = ({ kind, cents }: { kind: Kind; cents: number }): ReactElement => (
    <Entry key={kind} label={LABEL[kind]}>
      {kind === "agreed" ? money(cents) : signed(cents)}
    </Entry>
  );
  return (
    <div className={styles.account}>
      {plain.filter(({ kind }) => FIRST.has(kind)).map((row) => line(row))}
      {came.map(({ id, on, method, cents, returned }) => {
        const way =
          methods.find(({ code }) => code === method)?.name ?? method ?? copyPt.ledgerMethodMissing;
        const payment = details.payments[id];
        // While receiving, what came in and all went back is one line that adds nothing.
        if (!onFix && !onUndoRefund && cents === sum(returned) && returned.length > 0)
          return (
            <Entry
              key={id}
              label={formatMessage(copyPt.ledgerCameAndWent, date(on), way, money(cents))}
            >
              {money(0)}
            </Entry>
          );
        return (
          <div className={styles.receipt} key={id}>
            <Entry
              label={
                <>
                  {id === entering ? `${copyPt.ledgerEntersNow}, ` : ""}
                  {`${date(on)}, ${way}`}
                  {id === last && onFix ? (
                    <button className={styles.link} onClick={onFix} type="button">
                      {copyPt.ledgerFix}
                    </button>
                  ) : null}
                  {payment && onFix ? <ReceiptProofs payment={payment} /> : null}
                </>
              }
            >
              {signed(-cents)}
            </Entry>
            {returned.map((row, index) => (
              <Entry
                key={row.id ?? index}
                label={
                  <>
                    {formatMessage(copyPt.ledgerReturnedOn, date(row.on))}
                    {row.id && onUndoRefund ? (
                      <RefundFacts
                        onUndo={onUndoRefund}
                        receiptId={id}
                        refund={{ ...row, id: row.id }}
                      />
                    ) : null}
                  </>
                }
              >
                {signed(row.cents)}
              </Entry>
            ))}
          </div>
        );
      })}
      {extra > 0 ? <Entry label={copyPt.ledgerExcess}>{signed(extra)}</Entry> : null}
      {plain.filter(({ kind }) => !FIRST.has(kind)).map((row) => line(row))}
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
