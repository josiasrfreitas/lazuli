import { byDate, enrollmentOf, expectedOn, owedToday, type Expected } from "./charges.js";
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
    const owed = owedToday(charge, enrollmentOf(charge, ledger.enrollments), on);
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

/** One payment for this charge and others. What no charge takes becomes credit of the first. */
export function withSpreadReceipt<T extends LedgerFacts>(
  ledger: T,
  charge: Charge,
  money: Money,
): { ledger: T; shares: { charge: Charge; cents: number }[]; left: number } {
  const { targets, ...first } = money;
  let left = surplusOf(first.expected, first.cents, first.withoutFees);
  let next = pay(ledger, charge, { ...first, cents: first.cents - left });
  const shares: { charge: Charge; cents: number }[] = [];
  for (const { chargeId, receiptId } of targets) {
    const target = next.charges.find(({ id }) => id === chargeId);
    if (!target || left === 0) continue;
    const expected = expectedOn(target, enrollmentOf(target, next.enrollments), first.on);
    const cents = Math.min(left, expected.total);
    next = pay(next, target, { ...first, id: receiptId, cents, expected, withoutFees: false });
    shares.push({ charge: target, cents });
    left -= cents;
  }
  if (left === 0) return { ledger: next, shares, left };
  const kept = {
    ...next,
    charges: next.charges.map((row) =>
      row.id === charge.id && row.settled
        ? {
            ...row,
            settled: { ...row.settled, excess: row.settled.excess + left },
            receipts: row.receipts.map((receipt) =>
              receipt.id === first.id ? { ...receipt, cents: receipt.cents + left } : receipt,
            ),
          }
        : row,
    ),
  };
  return { ledger: withCredit(kept, charge, left), shares, left };
}
