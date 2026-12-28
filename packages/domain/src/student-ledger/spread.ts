import { accountOf } from "./account.js";
import { byDate, expectedOn, takesMoney, type Expected } from "./charges.js";
import { creditsGiven } from "./credits.js";
import { lastOnTime } from "./dates.js";
import { readReceipt, receivableOn, withCredit, withReceipt, type NewReceipt } from "./receipt.js";
import type { Charge, LedgerFacts } from "./types.js";

export type OpenCharge = { charge: Charge; owed: number };
/**
 * Where the surplus of a payment can go, oldest first: this student's charges and, in `outside`,
 * those of others who have the same payer. One that is worth exactly the surplus comes before the
 * others: it is most likely what the person paid.
 */
export function surplusTargets(
  ledger: LedgerFacts,
  input: { except: string; on: string; surplus: number; outside?: readonly LedgerFacts[] },
): OpenCharge[] {
  const { except, on, surplus, outside = [] } = input;
  const open = [ledger, ...outside].flatMap((books) =>
    byDate(books.charges).flatMap((charge) => {
      if (charge.id === except) return [];
      const account = accountOf(books, charge);
      if (!takesMoney(account)) return [];
      const { expected, refusal } = receivableOn(account, on);
      return !refusal && expected.total > 0 ? [{ charge, owed: expected.total }] : [];
    }),
  );
  return open.toSorted(
    (left, right) =>
      Number(right.owed === surplus) - Number(left.owed === surplus) ||
      left.charge.due.localeCompare(right.charge.due),
  );
}

/**
 * The student's overdue charges that a surplus settles, oldest first and as far as it goes. Nobody
 * pays ahead while something is late, so this is what a surplus means until the person says else.
 */
export function overdueReached(
  ledger: LedgerFacts,
  input: { except: string; on: string; today: string; surplus: number },
): string[] {
  let left = input.surplus;
  return byDate(surplusTargets(ledger, input).map(({ charge }) => charge)).flatMap((charge) => {
    const account = accountOf(ledger, charge);
    if (left <= 0 || lastOnTime(charge.due) >= input.today) return [];
    left -= receivableOn(account, input.on).expected.total;
    return [charge.id];
  });
}

/** What came in beyond this charge, with its late fee and interest unless none was charged. */
export function surplusOf(
  expected: Expected,
  { cents, withoutFees }: { cents: number; withoutFees: boolean },
): number {
  return Math.max(0, cents - (withoutFees ? expected.base : expected.total));
}

type Money = { charge: Charge } & Pick<
  NewReceipt,
  "id" | "on" | "cents" | "method" | "expected" | "apart"
> & {
    withoutFees: boolean;
    /** Charges that take the surplus, in this order, with the id of the receipt each one gets. */
    targets: readonly { chargeId: string; receiptId: string }[];
    /** Books of other students with the same payer, where some of the targets may be. */
    outside?: readonly LedgerFacts[];
  };

type Rest = Omit<Money, "targets" | "outside">;
/** Registers one part of the money. Whatever it does not cover stays open. */
function pay<T extends LedgerFacts>(ledger: T, { charge, ...money }: Rest): T {
  const { cents, expected, withoutFees, ...rest } = money;
  const reading = readReceipt({ expected, received: cents, typedFee: null, withoutFees });
  const short = cents < expected.total && !withoutFees;
  const answer = short ? "open" : (reading.answers[0] ?? null);
  return withReceipt(ledger, {
    charge,
    ...rest,
    cents,
    expected,
    reading,
    answer,
    agreeFrom: null,
  });
}

/** Money of a receipt that nothing used: it stays there as excess, and is still the student's. */
function withExcess<T extends LedgerFacts>(
  ledger: T,
  { chargeId, receiptId, cents }: { chargeId: string; receiptId: string; cents: number },
): T {
  return {
    ...ledger,
    charges: ledger.charges.map((row) =>
      row.id === chargeId && row.settled
        ? {
            ...row,
            settled: { ...row.settled, excess: row.settled.excess + cents },
            receipts: row.receipts.map((receipt) =>
              receipt.id === receiptId ? { ...receipt, cents: receipt.cents + cents } : receipt,
            ),
          }
        : row,
    ),
  };
}

type Share = { charge: Charge; cents: number };
export type Spread<T extends LedgerFacts> = {
  ledger: T;
  /** Charges of other students, as this money leaves them. */
  others: Charge[];
  shares: Share[];
  /** What no charge took. */
  left: number;
};
/** The books that have a charge: the student's own, or else those of another one. */
function whereIs(
  ledger: LedgerFacts,
  { chargeId, outside }: { chargeId: string; outside: readonly LedgerFacts[] },
): { target: Charge; books: LedgerFacts; own: boolean } | null {
  const isIt = ({ id }: Charge): boolean => id === chargeId;
  const mine = ledger.charges.find(isIt);
  if (mine) return { target: mine, books: ledger, own: true };
  const books = outside.find(({ charges }) => charges.some((row) => isIt(row)));
  const target = books?.charges.find(isIt);
  return books && target ? { target, books, own: false } : null;
}

/** As much as this charge is owed, up to what is left; null when it takes nothing. */
function payPart(
  books: LedgerFacts,
  { left, ...money }: Omit<Rest, "cents" | "expected" | "withoutFees"> & { left: number },
): { paid: LedgerFacts; cents: number } | null {
  const account = accountOf(books, money.charge);
  if (!takesMoney(account)) return null;
  const { expected, refusal } = receivableOn(account, money.on);
  const cents = Math.min(left, expected.total);
  if (refusal || cents === 0) return null;
  const paid = pay(books, { ...money, cents, expected, withoutFees: false });
  return paid === books ? null : { paid, cents };
}

/** What is left goes to the other charges, in the order they were named. */
function spreadOver<T extends LedgerFacts>(
  ledger: T,
  { targets, outside = [], cents, ...first }: Money,
): Spread<T> {
  let left = cents;
  let next = ledger;
  const shares: Share[] = [];
  const others: Charge[] = [];
  const used = new Set([first.charge.id]);
  for (const { chargeId, receiptId } of targets) {
    const found = whereIs(next, { chargeId, outside });
    if (!found || left === 0 || used.has(chargeId)) continue;
    used.add(chargeId);
    const { target, books, own } = found;
    const part = payPart(books, { ...first, charge: target, id: receiptId, left });
    if (!part) continue;
    if (own) next = part.paid as T;
    else others.push(...part.paid.charges.filter(({ id }) => id === chargeId));
    shares.push({ charge: target, cents: part.cents });
    left -= part.cents;
  }
  return { ledger: next, others, shares, left };
}

/**
 * One payment for this charge and others. No charge gets more than it is owed, nor anything when it
 * is settled, canceled or named again; what is left becomes credit of the first.
 */
export function withSpreadReceipt<T extends LedgerFacts>(ledger: T, money: Money): Spread<T> {
  const { targets: _targets, outside: _outside, ...first } = money;
  const { charge, cents, on } = first;
  if (cents <= 0 || !takesMoney(accountOf(ledger, charge)))
    return { ledger, others: [], shares: [], left: Math.max(0, cents) };
  const surplus = surplusOf(first.expected, first);
  const paid = pay(ledger, { ...first, cents: cents - surplus });
  if (paid === ledger) return { ledger, others: [], shares: [], left: cents };
  const spread = spreadOver(paid, { ...money, cents: surplus });
  const { left } = spread;
  if (left <= 0) return spread;
  const kept = withExcess(spread.ledger, { chargeId: charge.id, receiptId: first.id, cents: left });
  return { ...spread, ledger: withCredit(kept, { charge, cents: left, on }) };
}

export type FreeCredit = { from: Charge; cents: number };
/** What came in above a charge and no other took, oldest first, also when an enrollment holds it. */
export function freeCredits(ledger: LedgerFacts): FreeCredit[] {
  const given = creditsGiven({ ...ledger, enrollments: [] });
  return byDate(ledger.charges).flatMap((from) => {
    const cents = (from.settled?.excess ?? 0) - (given.get(from.id) ?? 0);
    return cents > 0 ? [{ from, cents }] : [];
  });
}

/** Takes as much of the student's free credit as this charge can use, the oldest first. */
export function withAllFreeCredit<T extends LedgerFacts>(
  ledger: T,
  { to, today }: { to: string; today: string },
): { ledger: T; used: number } {
  const ofTarget = (facts: LedgerFacts): number =>
    (facts.charges.find(({ id }) => id === to)?.credits ?? []).reduce(
      (sum, { cents }) => sum + cents,
      0,
    );
  let next = ledger;
  for (const { from } of freeCredits(ledger))
    next = withFreeCredit(next, { from: from.id, to, today });
  return { ledger: next, used: ofTarget(next) - ofTarget(ledger) };
}

/** What is used first is the money with no destination; only the rest leaves the enrollments. */
function withoutHeld<T extends LedgerFacts>(ledger: T, { from, cents }: FreeCredit): T {
  const excess = from.settled?.excess ?? 0;
  let left = cents - Math.max(0, excess - (creditsGiven(ledger).get(from.id) ?? 0));
  if (left <= 0) return ledger;
  const enrollments = ledger.enrollments.map((row) => {
    const credits = row.credits.flatMap((credit) => {
      if (credit.from !== from.id || left <= 0) return [credit];
      const taken = Math.min(left, credit.cents);
      left -= taken;
      return taken < credit.cents ? [{ ...credit, cents: credit.cents - taken }] : [];
    });
    return { ...row, credits };
  });
  return { ...ledger, enrollments };
}

/** Takes free credit off another charge, never beyond the credit or what is owed on `today`. */
export function withFreeCredit<T extends LedgerFacts>(
  ledger: T,
  { from, to, today }: { from: string; to: string; today: string },
): T {
  const free = freeCredits(ledger).find((credit) => credit.from.id === from);
  const target = ledger.charges.find(({ id }) => id === to);
  if (!free || !target || from === to) return ledger;
  const account = accountOf(ledger, target);
  if (!takesMoney(account)) return ledger;
  const cents = Math.min(free.cents, expectedOn(account, today).base);
  if (cents <= 0) return ledger;
  const rest = withoutHeld(ledger, { from: free.from, cents });
  return {
    ...rest,
    charges: rest.charges.map((row) =>
      row.id === to ? { ...row, credits: [...row.credits, { from, cents }] } : row,
    ),
  };
}
