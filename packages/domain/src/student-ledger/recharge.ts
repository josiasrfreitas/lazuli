import type { SettlementHistory } from "../settlement-corrections.js";
import type { SettlementPayment } from "../payment-settlement.js";
import {
  fitReceipt,
  recordReceipt,
  settledFrom,
  type PricedReceipt,
  type ReceiptChoice,
  type ReceiptRequest,
} from "../settlement-receipt.js";
import { accountOf, balanceOf, sumOf } from "./account.js";
import { takesMoney } from "./charges.js";
import { lastOnTime } from "./dates.js";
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

/**
 * The same amount priced again. When it no longer fits, null; with another due date, as much of it
 * as does, with no price when that is nothing.
 */
function fittedAgain(
  request: ReceiptRequest,
  { amountCents, isRedated }: { amountCents: number; isRedated: boolean },
): { priced: PricedReceipt | null; surplus: number } | null {
  const { priced } = fitReceipt({ ...request, amountCents });
  if (priced && priced.quote.remainingCents >= 0) return { priced, surplus: 0 };
  if (!isRedated) return null;
  const { priced: most } = fitReceipt(request);
  const receivedCents = most?.quote.receivedCents ?? 0;
  return { priced: receivedCents === 0 ? null : most, surplus: amountCents - receivedCents };
}

type Again = { history: SettlementHistory; surplus: number };
/**
 * Enters the same receipts again, in the same order; null when one of them no longer fits. With
 * another due date what was only charged for the delay goes, and money left over is a surplus.
 */
function receivedAgain(
  history: SettlementHistory,
  { receipts, isRedated }: { receipts: Charge["receipts"]; isRedated: boolean },
): Again | null {
  const ids = new Set(receipts.map(({ id }) => id));
  const payments = history.payments
    .filter(({ sourceId, amountCents }) => ids.has(sourceId ?? "") && amountCents > 0)
    .toSorted((left, right) => (left.recordedAt ?? "").localeCompare(right.recordedAt ?? ""));
  let next = withoutReceipts(history, ids);
  let surplus = 0;
  for (const payment of payments) {
    const { date, amountCents, sourceId = "", recordedAt = "" } = payment;
    const { choice, forgivenCents } = decidedOn(history, payment);
    const isOnTime = isRedated && date <= lastOnTime(history.terms.dueDate);
    const { lateFeeCents: _fee, interestCents: _interest, ...onTime } = choice;
    const request = { history: next, date, choice: isOnTime ? onTime : choice, recordedAt };
    const fitted = fittedAgain(request, { amountCents, isRedated });
    if (!fitted) return null;
    surplus += fitted.surplus;
    if (fitted.priced)
      next = recordReceipt(request, { priced: fitted.priced, sourceId, forgivenCents });
  }
  return { history: next, surplus };
}

/** Without the money that was given back, nor anything charged or discounted because of it. */
function withoutReturned(
  history: SettlementHistory,
  receipts: Charge["receipts"],
): { history: SettlementHistory; receipts: Charge["receipts"] } {
  const returned = new Map<string, number>();
  for (const { sourceId = "", amountCents } of history.refunds)
    returned.set(sourceId, (returned.get(sourceId) ?? 0) + amountCents);
  const payments = history.payments.map((row) => ({
    ...row,
    amountCents: row.amountCents - (returned.get(row.sourceId ?? "") ?? 0),
  }));
  return {
    history: { ...history, payments, refunds: [] },
    receipts: receipts.map((row) => {
      const cents = returned.get(row.id) ?? 0;
      return cents === 0 ? row : { ...row, uncounted: (row.uncounted ?? 0) + cents };
    }),
  };
}

/**
 * A charge with money in whose date, amount or terms changed: what each receipt was charged is
 * worked out again, as if it had always been like this. One that is settled keeps how its money
 * was divided. When the due date was wrong, money given back counts for nothing.
 */
export function recharged<T extends LedgerFacts>(
  ledger: T,
  { id, isRedated }: { id: string; isRedated: boolean },
): Surplus<T> {
  const same = { ledger, surplus: 0 };
  const charge = ledger.charges.find((row) => row.id === id);
  if (!charge || charge.extended) return same;
  const account = accountOf(ledger, charge);
  const hasReturned = account.history.refunds.length > 0;
  if (!takesMoney(account) || (hasReturned && !isRedated)) return same;
  if (charge.credits.length > 0 && !hasReturned) return same;
  const counted = withoutReturned(account.history, charge.receipts);
  const again = receivedAgain(counted.history, { receipts: counted.receipts, isRedated });
  if (!again || balanceOf({ ...account, history: again.history }) < 0) return same;
  const settled = settledFrom(again.history, counted.receipts);
  const { receipts } = counted;
  const next = {
    ...ledger,
    charges: ledger.charges.map((row) => (row.id === id ? { ...row, receipts, settled } : row)),
    timelines: { ...ledger.timelines, [id]: again.history },
  };
  return { ledger: withCredit(next, { charge, cents: again.surplus }), surplus: again.surplus };
}

type Surplus<T> = { ledger: T; surplus: number };
function withCredit<T extends LedgerFacts>(
  ledger: T,
  { charge, cents }: { charge: Charge; cents: number },
): T {
  if (cents === 0) return ledger;
  const credit = { from: charge.id, cents };
  return {
    ...ledger,
    enrollments: ledger.enrollments.map((row) =>
      row.id === charge.enrollmentId ? { ...row, credits: [...row.credits, credit] } : row,
    ),
  };
}

/**
 * Worth less than what already came in for it: the money above is of the enrollment, to be used on
 * another charge or given back.
 */
export function withSurplus<T extends LedgerFacts>(ledger: T, id: string): Surplus<T> {
  const charge = ledger.charges.find((row) => row.id === id);
  const surplus = charge?.settled ? Math.max(0, -balanceOf(accountOf(ledger, charge))) : 0;
  if (!charge?.settled || surplus === 0) return { ledger, surplus: 0 };
  const settled = { ...charge.settled, excess: charge.settled.excess + surplus };
  const charges = ledger.charges.map((row) => (row.id === id ? { ...row, settled } : row));
  return { surplus, ledger: withCredit({ ...ledger, charges }, { charge, cents: surplus }) };
}
