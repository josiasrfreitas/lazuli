import { accountOf } from "./account.js";
import { byDate, expectedOn, owedToday, takesMoney, type Expected } from "./charges.js";
import { creditsGiven } from "./credits.js";
import { readReceipt, withCredit, withReceipt, type NewReceipt } from "./receipt.js";
import type { Charge, LedgerFacts } from "./types.js";

export type OpenCharge = { charge: Charge; owed: number };
/**
 * Where the surplus of a payment can go, oldest first. One that is worth exactly the surplus comes
 * before the others: it is most likely what the person paid.
 */
export function surplusTargets(
  ledger: LedgerFacts,
  { except, on, surplus }: { except: string; on: string; surplus: number },
): OpenCharge[] {
  const open = byDate(ledger.charges).flatMap((charge) => {
    if (charge.id === except) return [];
    const owed = owedToday(accountOf(ledger, charge), on);
    return owed > 0 ? [{ charge, owed }] : [];
  });
  return open.toSorted((a, b) => Number(b.owed === surplus) - Number(a.owed === surplus));
}

/** What came in beyond this charge, with its late fee and interest unless none was charged. */
export function surplusOf(expected: Expected, cents: number, withoutFees: boolean): number {
  return Math.max(0, cents - (withoutFees ? expected.base : expected.total));
}

type Money = Pick<NewReceipt, "id" | "on" | "cents" | "method" | "expected" | "apart"> & {
  withoutFees: boolean;
  /** Charges that take the surplus, in this order, with the id of the receipt each one gets. */
  targets: readonly { chargeId: string; receiptId: string }[];
};

/** Registers one part of the money. Whatever it does not cover stays open. */
function pay<T extends LedgerFacts>(ledger: T, charge: Charge, money: Omit<Money, "targets">): T {
  const { cents, expected, withoutFees, ...rest } = money;
  const reading = readReceipt({ expected, received: cents, typedFee: null, withoutFees });
  const short = cents < expected.total && !withoutFees;
  const answer = short ? "open" : (reading.answers[0] ?? null);
  return withReceipt(ledger, charge, {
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

/**
 * One payment for this charge and others. No charge gets more than it is owed, nor anything when it
 * is settled, canceled or named again; what is left becomes credit of the first.
 */
export function withSpreadReceipt<T extends LedgerFacts>(
  ledger: T,
  charge: Charge,
  money: Money,
): { ledger: T; shares: { charge: Charge; cents: number }[]; left: number } {
  const { targets, ...first } = money;
  if (first.cents <= 0 || !takesMoney(accountOf(ledger, charge)))
    return { ledger, shares: [], left: Math.max(0, first.cents) };
  let left = surplusOf(first.expected, first.cents, first.withoutFees);
  let next = pay(ledger, charge, { ...first, cents: first.cents - left });
  const shares: { charge: Charge; cents: number }[] = [];
  const used = new Set([charge.id]);
  for (const { chargeId, receiptId } of targets) {
    const target = next.charges.find(({ id }) => id === chargeId);
    if (!target || left === 0 || used.has(chargeId)) continue;
    used.add(chargeId);
    const account = accountOf(next, target);
    if (!takesMoney(account)) continue;
    const expected = expectedOn(account, first.on);
    const cents = Math.min(left, expected.total);
    if (cents === 0) continue;
    next = pay(next, target, { ...first, id: receiptId, cents, expected, withoutFees: false });
    shares.push({ charge: target, cents });
    left -= cents;
  }
  if (left > 0) {
    next = withExcess(next, { chargeId: charge.id, receiptId: first.id, cents: left });
    next = withCredit(next, charge, left);
  }
  return { ledger: next, shares, left };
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
