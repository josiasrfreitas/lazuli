import { quoteSettlement, type SettlementPayment } from "../payment-settlement.js";
import { settlementKnownOn } from "../settlement-corrections.js";
import { accountOf, balanceOf, nextRecordedAt, sumOf, type Account } from "./account.js";
import { daysBetween, lastOnTime } from "./dates.js";
import { termOf } from "./terms.js";
import type { Charge, ClassStay, LedgerEnrollment, LedgerFacts } from "./types.js";

const DAYS_PER_MONTH = 30;

export function byDate(rows: readonly Charge[]): Charge[] {
  return rows.toSorted((left, right) => left.due.localeCompare(right.due));
}
/** Something came in and was not all given back. */
export function isPaid(charge: Charge): boolean {
  return charge.receipts.some(({ cents }) => cents > 0);
}
/** False for money that was given back before the due date was corrected. */
const counts = ({ cents, uncounted }: Charge["receipts"][number]): boolean =>
  cents > 0 || !uncounted;
/** Written as received, even while its amount is still being typed. */
export function hasReceipt(charge: Charge): boolean {
  return charge.receipts.length > 0;
}
export function receivedOf(charge: Charge): number {
  return charge.receipts.reduce((sum, { cents }) => sum + cents, 0);
}
export function creditOf({ credits }: Pick<Charge, "credits">): number {
  return credits.reduce((sum, { cents }) => sum + cents, 0);
}
export function enrollmentOf(
  charge: Pick<Charge, "enrollmentId">,
  enrollments: readonly LedgerEnrollment[],
): LedgerEnrollment | undefined {
  return enrollments.find(({ id }) => id === charge.enrollmentId);
}

export function tuitionOf(rows: readonly Charge[], enrollmentId: string): Charge[] {
  return byDate(
    rows.filter(
      (row) => row.kind === "TUITION" && row.enrollmentId === enrollmentId && !row.canceled,
    ),
  );
}
export function openTuition(rows: readonly Charge[], enrollmentId: string): Charge[] {
  return tuitionOf(rows, enrollmentId).filter((row) => !isPaid(row));
}

export type Place = { at: number; of: number };
/**
 * "3 de 12", by the number each installment has in its order, the same one Recebíveis says. It is
 * no count of the rows: a new due date keeps it, and so does a cancelled one. Older changes removed
 * rows without numbering the rest again, so the total never falls behind: no "7 de 6".
 */
export function placesOf(
  rows: readonly { id: string; orderId: string; sequence: number }[],
): Map<string, Place> {
  const totals = new Map<string, { count: number; last: number }>();
  for (const { orderId, sequence } of rows) {
    const { count, last } = totals.get(orderId) ?? { count: 0, last: 0 };
    totals.set(orderId, { count: count + 1, last: Math.max(last, sequence) });
  }
  return new Map(
    rows.map(({ id, orderId, sequence }) => {
      const { count, last } = totals.get(orderId)!;
      return [id, { at: sequence, of: Math.max(count, last) }];
    }),
  );
}

/** The agreed amount less the discount that never depends on the day, and less any credit. */
export function baseOf(charge: Charge, enrollment: LedgerEnrollment | undefined): number {
  const discount = termOf({ charge, enrollment }, "discount") ?? 0;
  return Math.max(0, charge.cents - discount - creditOf(charge));
}

/** Paid only in part: something of the charge, or of its late fee and interest, is still owed. */
export function isPartial(account: Account): boolean {
  const { charge } = account;
  return isPaid(charge) && !charge.canceled && balanceOf(account) > 0;
}
/** What is still open of the charge itself after a payment that did not cover it. */
export function remainingOf(account: Account): number {
  if (!isPartial(account)) return 0;
  return Math.max(0, balanceOf(account) - (account.charge.settled?.pending ?? 0));
}
/** The credit of other charges was worth all of it, so there is no receipt of its own. */
export function isCoveredByCredit({
  charge,
  enrollment,
}: Pick<Account, "charge" | "enrollment">): boolean {
  return !isPaid(charge) && creditOf(charge) > 0 && baseOf(charge, enrollment) === 0;
}
/** Whether money can still come in for it. */
export function takesMoney(account: Account): boolean {
  if (isCoveredByCredit(account)) return false;
  return !account.charge.canceled && (!isPaid(account.charge) || isPartial(account));
}

export type Expected = {
  /** What is open of the charge itself. */
  base: number;
  /** The discount this payment has, or that could still be granted once it is late. */
  punctual: number;
  lateFee: number;
  interest: number;
  /** The part of `lateFee` that nobody recorded yet: agreed, and up to who receives to take. */
  suggestedFee: number;
  /** Interest since the last fact, which this payment records. */
  newInterest: number;
  /** Days that `interest` counts; zero when it adds up more than one stretch. */
  days: number;
  /** Days after the due date, whatever came in or went back since then. */
  daysLate: number;
  late: boolean;
  total: number;
};
/** How long the interest of `on` counts, when it is one stretch that a number of days can tell. */
function interestDays(
  { charge, history }: Account,
  { on, daysLate, carried }: { on: string; daysLate: number; carried: boolean },
): number {
  // Already on the books: all of the delay, unless some of it was paid or left behind by a new date.
  if (carried) return charge.extended || (charge.settled?.interest ?? 0) > 0 ? 0 : daysLate;
  const paidOn = charge.receipts.findLast((row) => row.on <= on && counts(row))?.on ?? "";
  const since = paidOn > charge.due ? paidOn : charge.due;
  if (history.refunds.some(({ date }) => date > since && date <= on)) return 0;
  return Math.min(daysLate, Math.max(0, daysBetween(since, on)));
}
/** The late fee nobody recorded yet, and what is still owed of the one that was charged. */
function lateFeeOn(
  { charge, enrollment, history }: Account,
  { late, settlementCents, owed }: { late: boolean; settlementCents: number; owed: number },
): { suggestedFee: number; pendingFee: number } {
  const agreedFee = termOf({ charge, enrollment }, "lateFee") ?? 0;
  const paidFee = charge.settled?.lateFee ?? 0;
  // The late fee is charged once: with the first money that comes in late, even if it went back.
  const fees = history.chargeAdjustments.filter(({ mark }) => mark === "lateFee");
  const charged = paidFee > 0 || fees.length > 0;
  const chargedFee = fees.length > 0 ? sumOf(fees) : agreedFee;
  return {
    suggestedFee: late && !charged && settlementCents > 0 ? agreedFee : 0,
    pendingFee: charged ? Math.min(owed, Math.max(0, chargedFee - paidFee)) : 0,
  };
}
/**
 * What is owed when the money comes in on this day: the same quote, over the same dated facts, that
 * the server charges by (decision 0027). Only the agreed late fee is added to it.
 */
export function expectedOn(account: Account, on: string): Expected {
  const { charge, history } = account;
  const input = settlementKnownOn(history, on);
  const quote = quoteSettlement(input);
  const { settlementCents, outstandingChargesCents: owed, newInterestCents } = quote;
  const late = Boolean(on) && on > lastOnTime(charge.due);
  const { suggestedFee, pendingFee } = lateFeeOn(account, { late, settlementCents, owed });
  // Money given back leaves the discount it had on the charge, and nobody takes the same one twice.
  const granted =
    sumOf(history.principalAdjustments.filter(({ mark }) => mark === "punctuality")) < 0;
  const latePunctual = granted
    ? 0
    : quoteSettlement({ ...input, grantDiscountAnyDate: true }).discountCents;
  const punctual = late ? latePunctual : quote.discountCents;
  const interest = owed - pendingFee;
  const daysLate = late ? Math.max(0, daysBetween(charge.due, on)) : 0;
  return {
    base: settlementCents + quote.discountCents - owed,
    punctual,
    lateFee: suggestedFee + pendingFee,
    interest,
    suggestedFee,
    newInterest: newInterestCents,
    days: interestDays(account, { on, daysLate, carried: interest > newInterestCents }),
    daysLate,
    late,
    total: settlementCents + suggestedFee,
  };
}
export function monthlyInterest(interest: number, days: number): number {
  return days > 0 ? Math.round((interest * DAYS_PER_MONTH) / days) : interest;
}

/** What was given up on this day by an agreement already there, together with what is now. */
function forgivenOn(
  extended: Charge["extended"],
  { today, forgiven }: { today: string; forgiven: number },
): { forgiven?: number } {
  const all = forgiven + (extended?.on === today ? (extended.forgiven ?? 0) : 0);
  return all > 0 ? { forgiven: all } : {};
}

type Agreed = { charge: Charge; due: string; today: string; forgiven?: number };
/**
 * An agreement about a charge: the interest so far is written down, less what is given up, and
 * with a later `due` nothing else runs until it.
 */
function agree<T extends LedgerFacts>(ledger: T, agreed: Agreed): T {
  const { charge, due, today, forgiven = 0 } = agreed;
  const account = accountOf(ledger, charge);
  if (!takesMoney(account)) return ledger;
  const { history } = account;
  const added = quoteSettlement(settlementKnownOn(history, today)).newInterestCents;
  const extended = {
    on: today,
    owed: Math.max(0, (charge.extended?.owed ?? 0) + added - forgiven),
    from: due > today ? due : today,
    ...forgivenOn(charge.extended, { today, forgiven }),
  };
  const settled = charge.settled && {
    ...charge.settled,
    pending: Math.max(0, charge.settled.pending + added - forgiven),
  };
  const at = { date: today, recordedAt: nextRecordedAt(history) };
  const entry = (amountCents: number): SettlementPayment[] =>
    amountCents === 0 ? [] : [{ ...at, amountCents, sourceId: `term:${today}` }];
  const timeline = {
    ...history,
    postedInterest: [...history.postedInterest, ...entry(added)],
    chargeAdjustments: [...history.chargeAdjustments, ...entry(-forgiven)],
    suspensions:
      due === charge.due
        ? history.suspensions
        : [...history.suspensions, { ...at, newDueDate: due }],
  };
  return {
    ...ledger,
    charges: ledger.charges.map((row) =>
      row.id === charge.id ? { ...charge, due, extended, settled } : row,
    ),
    timelines: { ...ledger.timelines, [charge.id]: timeline },
  };
}

/** More time to pay: what the delay cost so far stays owed, and nothing else runs until `due`. */
export function giveMoreTime<T extends LedgerFacts>(
  ledger: T,
  { charge, due, today }: { charge: Charge; due: string; today: string },
): T {
  return agree(ledger, { charge, due, today });
}

/** Late fee and interest already charged or run up to a day; what is only suggested is not here. */
export function chargesOwed(account: Account, on: string): number {
  if (!takesMoney(account)) return 0;
  return quoteSettlement(settlementKnownOn(account.history, on)).outstandingChargesCents;
}

/** Gives up what the delay cost so far, or part of it. Interest runs again from today. */
export function forgiveCharges<T extends LedgerFacts>(
  ledger: T,
  { charge, cents, today }: { charge: Charge; cents?: number | undefined; today: string },
): T {
  const owed = chargesOwed(accountOf(ledger, charge), today);
  const forgiven = Math.min(owed, cents ?? owed);
  return forgiven > 0 ? agree(ledger, { charge, due: charge.due, today, forgiven }) : ledger;
}

export type ChargeStatus = "paid" | "partial" | "late" | "open" | "canceled";
export function chargeStatus(account: Account, today: string): ChargeStatus {
  const { charge } = account;
  if (charge.canceled) return "canceled";
  if (isPaid(charge)) return isPartial(account) ? "partial" : "paid";
  if (isCoveredByCredit(account)) return "paid";
  return lastOnTime(charge.due) < today ? "late" : "open";
}
/** Its day passed and something is still owed, also when a part was paid. */
export const isOverdue = (account: Account, today: string): boolean =>
  takesMoney(account) && lastOnTime(account.charge.due) < today;
export function owedToday(account: Account, today: string): number {
  return takesMoney(account) ? expectedOn(account, today).total : 0;
}

export type LedgerSummary = {
  late: number;
  lateCount: number;
  next: Charge | null;
  nextCents: number;
  /** Something still falls due, and all of it was paid ahead. */
  allAhead: boolean;
  /** All that is still to come in, late or not. */
  owed: number;
  /** Everything that came in during the year of `today`. */
  received: number;
  /** The charge that has been waiting the longest. */
  oldest: Charge | null;
};
/** What came in for a charge in a year, written as it starts a date. */
const receivedIn = ({ receipts }: Charge, year: string): number =>
  receipts.filter(({ on }) => on.startsWith(year)).reduce((sum, { cents }) => sum + cents, 0);
/** Adds what is owed today to the side it is on. */
function addOwed(
  summary: LedgerSummary,
  { charge, owed, coming }: { charge: Charge; owed: number; coming: boolean },
): void {
  summary.oldest ??= charge;
  summary.owed += Math.max(0, owed);
  if (!coming) {
    summary.late += owed;
    summary.lateCount += 1;
  } else if (owed > 0 && !summary.next) {
    summary.next = charge;
    summary.nextCents = owed;
  }
}
export function ledgerSummary(ledger: LedgerFacts, today: string): LedgerSummary {
  const summary: LedgerSummary = {
    late: 0,
    lateCount: 0,
    next: null,
    nextCents: 0,
    allAhead: false,
    owed: 0,
    received: 0,
    oldest: null,
  };
  const year = today.slice(0, today.indexOf("-") + 1);
  for (const charge of byDate(ledger.charges)) {
    summary.received += receivedIn(charge, year);
    const account = accountOf(ledger, charge);
    // One paid in part is only late once its date passes, like any other.
    const coming = lastOnTime(charge.due) >= today;
    if (!takesMoney(account)) {
      if (coming && chargeStatus(account, today) === "paid") summary.allAhead = true;
      continue;
    }
    addOwed(summary, { charge, owed: expectedOn(account, today).total, coming });
  }
  if (summary.next) summary.allAhead = false;
  return summary;
}

export function classNow(
  { classes }: Pick<LedgerEnrollment, "classes">,
  today: string,
): ClassStay | null {
  const stays = classes.toSorted((left, right) => left.from.localeCompare(right.from));
  const begun = stays.filter(({ from }) => from <= today);
  return begun.findLast(({ to }) => to === null || to >= today) ?? begun.at(-1) ?? stays[0] ?? null;
}
/** The enrollment whose period covers the date; the newest wins when two do. */
export function suggestEnrollment(
  enrollments: readonly LedgerEnrollment[],
  date: string,
): LedgerEnrollment | null {
  return enrollments.findLast(({ start, end }) => date >= start && date <= end) ?? null;
}
