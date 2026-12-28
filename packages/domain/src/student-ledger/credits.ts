import { baseOf, byDate, enrollmentOf, isPaid } from "./charges.js";
import type { Charge, Credit, LedgerFacts } from "./types.js";

export type CreditUse = {
  /** Charges that got cheaper, with how much. */
  used: { charge: Charge; cents: number }[];
  /** No open charge could take it: the school owes it to the student. */
  left: number;
};

/**
 * Money already overpaid never disappears with the charge it was reserved for. The credit of
 * charges that were cancelled or removed goes to the oldest open ones of the same enrollment, and
 * what does not fit stays with the enrollment, to be given back.
 */
export function resettleCredits<T extends LedgerFacts>(
  { before, after }: { before: T; after: T },
  enrollmentId: string,
): { ledger: T; use: CreditUse } {
  const now = new Map(after.charges.map((row) => [row.id, row]));
  const loose: Credit[] = before.charges.flatMap((row) => {
    if (row.enrollmentId !== enrollmentId) return [];
    const current = now.get(row.id);
    return !current || current.canceled ? row.credits : [];
  });
  const use: CreditUse = { used: [], left: 0 };
  if (loose.length === 0) return { ledger: after, use };
  const taken = new Map<string, Credit[]>();
  for (const charge of byDate(after.charges)) {
    if (charge.enrollmentId !== enrollmentId || charge.canceled || isPaid(charge)) continue;
    let room = baseOf(charge, enrollmentOf(charge, after.enrollments));
    const added: Credit[] = [];
    while (room > 0 && loose[0]) {
      const cents = Math.min(room, loose[0].cents);
      added.push({ from: loose[0].from, cents });
      room -= cents;
      if (cents === loose[0].cents) loose.shift();
      else loose[0] = { ...loose[0], cents: loose[0].cents - cents };
    }
    if (added.length === 0) continue;
    taken.set(charge.id, [...charge.credits, ...added]);
    use.used.push({ charge, cents: added.reduce((sum, { cents }) => sum + cents, 0) });
  }
  use.left = loose.reduce((sum, { cents }) => sum + cents, 0);
  return {
    ledger: {
      ...after,
      charges: after.charges.map((row) => {
        if (row.canceled && row.credits.length > 0) return { ...row, credits: [] };
        const credits = taken.get(row.id);
        return credits ? { ...row, credits } : row;
      }),
      enrollments: after.enrollments.map((item) =>
        item.id === enrollmentId && loose.length > 0
          ? { ...item, credits: [...item.credits, ...loose] }
          : item,
      ),
    },
    use,
  };
}

/** By charge, how much of what it received above went to other charges or to an enrollment. */
export function creditsGiven({ charges, enrollments }: LedgerFacts): Map<string, number> {
  const given = new Map<string, number>();
  for (const { credits } of [...charges, ...enrollments])
    for (const { from, cents } of credits) given.set(from, (given.get(from) ?? 0) + cents);
  return given;
}

/** The credit that came from a receipt goes away with it. */
export function withoutCreditsFrom<T extends LedgerFacts>(ledger: T, chargeId: string): T {
  const keep = <R extends { credits: Credit[] }>(row: R): R =>
    row.credits.some(({ from }) => from === chargeId)
      ? { ...row, credits: row.credits.filter(({ from }) => from !== chargeId) }
      : row;
  return {
    ...ledger,
    charges: ledger.charges.map((row) => keep(row)),
    enrollments: ledger.enrollments.map((row) => keep(row)),
  };
}
