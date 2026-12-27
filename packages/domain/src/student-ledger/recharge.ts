import type { SettlementHistory } from "../settlement-corrections.js";
import type { SettlementPayment } from "../payment-settlement.js";
import {
  fitReceipt,
  recordReceipt,
  settledFrom,
  type ReceiptChoice,
} from "../settlement-receipt.js";
import { accountOf, balanceOf, sumOf } from "./account.js";
import { isPartial } from "./charges.js";
import type { Charge, LedgerFacts } from "./types.js";

type Decided = { choice: ReceiptChoice; forgivenCents: number };

/** What was decided about a receipt when it came in, read from what it left on the books. */
function decidedOn(history: SettlementHistory, payment: SettlementPayment): Decided {
  const of = (rows: SettlementPayment[]): SettlementPayment[] =>
    rows.filter(({ sourceId, mark }) => sourceId === payment.sourceId && mark !== "correction");
  const charges = of(history.chargeAdjustments);
  const typed = charges.filter(({ mark, waives }) => mark === undefined && waives === undefined);
  const replaces = charges.some(({ waives }) => waives === "newInterest");
  return {
    choice: {
      lateFeeCents: sumOf(charges.filter(({ mark }) => mark === "lateFee")),
      interestCents: replaces || typed.length > 0 ? sumOf(typed) : undefined,
      grantsPunctuality: history.grantDates.includes(payment.date),
      forgivesCharges: charges.some(({ waives }) => waives === "everything"),
    },
    forgivenCents: -sumOf(
      of(history.principalAdjustments).filter(({ mark }) => mark === "forgiven"),
    ),
  };
}

/** The books without the receipts nor anything written because of them. */
function withoutReceipts(history: SettlementHistory, ids: ReadonlySet<string>): SettlementHistory {
  const keep = (rows: SettlementPayment[]): SettlementPayment[] =>
    rows.filter(({ sourceId, mark }) => mark !== "correction" && !ids.has(sourceId ?? ""));
  return {
    ...history,
    payments: keep(history.payments),
    principalAdjustments: keep(history.principalAdjustments),
    chargeAdjustments: keep(history.chargeAdjustments),
    postedInterest: keep(history.postedInterest),
    grantDates: [],
  };
}

/** Enters the same receipts again, in the same order; null when one of them no longer fits. */
function receivedAgain(
  history: SettlementHistory,
  receipts: Charge["receipts"],
): SettlementHistory | null {
  const ids = new Set(receipts.map(({ id }) => id));
  const payments = history.payments
    .filter(({ sourceId, amountCents }) => ids.has(sourceId ?? "") && amountCents > 0)
    .toSorted((left, right) => (left.recordedAt ?? "").localeCompare(right.recordedAt ?? ""));
  let next = withoutReceipts(history, ids);
  for (const payment of payments) {
    const { date, amountCents, sourceId = "", recordedAt = "" } = payment;
    const { choice, forgivenCents } = decidedOn(history, payment);
    const request = { history: next, date, amountCents, choice, recordedAt };
    const { priced } = fitReceipt(request);
    if (!priced || priced.quote.remainingCents < 0) return null;
    next = recordReceipt(request, { priced, sourceId, forgivenCents });
  }
  return next;
}

/**
 * A charge paid in part whose date, amount or terms changed: what each receipt was charged is
 * worked out again, as if it had always been like this. One that is settled keeps how its money
 * was divided, and so does one whose receipts would no longer fit.
 */
export function recharged<T extends LedgerFacts>(ledger: T, id: string): T {
  const charge = ledger.charges.find((row) => row.id === id);
  if (!charge || charge.extended || charge.credits.length > 0) return ledger;
  const account = accountOf(ledger, charge);
  if (!isPartial(account) || account.history.refunds.length > 0) return ledger;
  const history = receivedAgain(account.history, charge.receipts);
  if (!history || balanceOf({ ...account, history }) < 0) return ledger;
  const settled = settledFrom(history, charge.receipts);
  return {
    ...ledger,
    charges: ledger.charges.map((row) => (row.id === id ? { ...row, settled } : row)),
    timelines: { ...ledger.timelines, [id]: history },
  };
}

/**
 * Worth less than what already came in for it: the money above is of the enrollment, to be used on
 * another charge or given back.
 */
export function withSurplus<T extends LedgerFacts>(
  ledger: T,
  id: string,
): { ledger: T; surplus: number } {
  const charge = ledger.charges.find((row) => row.id === id);
  const surplus = charge?.settled ? Math.max(0, -balanceOf(accountOf(ledger, charge))) : 0;
  if (!charge?.settled || surplus === 0) return { ledger, surplus: 0 };
  const settled = { ...charge.settled, excess: charge.settled.excess + surplus };
  const credit = { from: id, cents: surplus };
  return {
    surplus,
    ledger: {
      ...ledger,
      charges: ledger.charges.map((row) => (row.id === id ? { ...row, settled } : row)),
      enrollments: ledger.enrollments.map((row) =>
        row.id === charge.enrollmentId ? { ...row, credits: [...row.credits, credit] } : row,
      ),
    },
  };
}
