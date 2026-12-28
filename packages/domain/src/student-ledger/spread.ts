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

/** Registers one part of the money. Whatever it does not cover stays open. */
function pay<T extends LedgerFacts>(
  ledger: T,
  { charge, ...money }: Omit<Money, "targets" | "outside">,
): T {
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
/**
 * One payment for this charge and others. No charge gets more than it is owed, nor anything when it
 * is settled, canceled or named again; what is left becomes credit of the first.
 */
export function withSpreadReceipt<T extends LedgerFacts>(ledger: T, money: Money): Spread<T> {
  const { charge, targets, outside = [], ...first } = money;
  if (first.cents <= 0 || !takesMoney(accountOf(ledger, charge)))
    return { ledger, others: [], shares: [], left: Math.max(0, first.cents) };
  let left = surplusOf(first.expected, first);
  let next = pay(ledger, { ...first, charge, cents: first.cents - left });
  if (next === ledger) return { ledger, others: [], shares: [], left: first.cents };
  const shares: Share[] = [];
  const others: Charge[] = [];
  const used = new Set([charge.id]);
  for (const { chargeId, receiptId } of targets) {
    const isIt = ({ id }: Charge): boolean => id === chargeId;
    const elsewhere = outside.find((books) => books.charges.some(isIt));
    const target = next.charges.find(isIt) ?? elsewhere?.charges.find(isIt);
    if (!target || left === 0 || used.has(chargeId)) continue;
    used.add(chargeId);
    const own = next.charges.includes(target);
    const account = accountOf(own || !elsewhere ? next : elsewhere, target);
    if (!takesMoney(account)) continue;
    const { expected, refusal } = receivableOn(account, first.on);
    const cents = Math.min(left, expected.total);
    if (refusal || cents === 0) continue;
    const part = { ...first, charge: target, id: receiptId, cents, expected, withoutFees: false };
    const books = own || !elsewhere ? next : elsewhere;
    const paid = pay(books, part);
    if (paid === books) continue;
    if (own) next = paid as T;
    else others.push(...paid.charges.filter(isIt));
    shares.push({ charge: target, cents });
    left -= cents;
  }
  if (left > 0) {
    next = withExcess(next, { chargeId: charge.id, receiptId: first.id, cents: left });
    next = withCredit(next, { charge, cents: left, on: first.on });
  }
  return { ledger: next, others, shares, left };
}

export type FreeCredit = { from: Charge; cents: number };
/** What came in above a charge and went nowhere yet, oldest first. */
export function freeCredits(ledger: LedgerFacts): FreeCredit[] {
  const given = creditsGiven(ledger);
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
  return {
    ...ledger,
    charges: ledger.charges.map((row) =>
      row.id === to ? { ...row, credits: [...row.credits, { from, cents }] } : row,
    ),
  };
}
