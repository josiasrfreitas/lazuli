import { accountOf, sumOf } from "./account.js";
import { giveMoreTime, isPaid, takesMoney } from "./charges.js";
import { lastOnTime } from "./dates.js";
import type { Charge, LedgerFacts } from "./types.js";

/**
 * An overdue charge that goes to a day ahead has two readings with different money: the school gave
 * more time, and the interest so far stays owed, or the date was wrong, and nothing was ever late.
 */
export function asksWhy(
  ledger: LedgerFacts,
  charge: Charge,
  { due, today }: { due: string; today: string },
): boolean {
  if (due <= today || charge.extended || lastOnTime(charge.due) >= today) return false;
  return takesMoney(accountOf(ledger, charge));
}

/** The charges that changed date and could mean either thing. */
export function askedCharges(before: LedgerFacts, after: LedgerFacts, today: string): Charge[] {
  const now = new Map(after.charges.map((row) => [row.id, row]));
  return before.charges.filter((row) => {
    const due = now.get(row.id)?.due ?? row.due;
    return due !== row.due && asksWhy(before, row, { due, today });
  });
}

/** Of what only changed date, turns into more time every charge that was overdue. */
export function asMoreTime<T extends LedgerFacts>(before: T, after: T, today: string): T {
  let next: T = { ...after, timelines: after.timelines ?? before.timelines };
  for (const { id, due: was } of askedCharges(before, after, today)) {
    const row = after.charges.find((item) => item.id === id);
    if (row) next = giveMoreTime(next, { ...row, due: was }, { due: row.due, today });
  }
  return next;
}

/** A receipt worked out with the time given: it has to leave before the time is taken back. */
export function paidAfterTime(ledger: LedgerFacts, charge: Charge): boolean {
  const { extended } = charge;
  if (!extended || !isPaid(charge)) return false;
  const { payments, suspensions } = accountOf(ledger, charge).history;
  const given = suspensions.findLast(({ date }) => date === extended.on)?.recordedAt;
  const held = new Set(charge.receipts.filter(({ cents }) => cents > 0).map(({ id }) => id));
  return payments.some(
    ({ date, sourceId, recordedAt }) =>
      sourceId !== undefined &&
      held.has(sourceId) &&
      date >= extended.on &&
      (given === undefined || recordedAt === undefined || recordedAt > given),
  );
}

/** Takes back the newest time given: the date there was before it, without the interest it kept. */
export function takeTimeBack<T extends LedgerFacts>(ledger: T, charge: Charge, due: string): T {
  const { extended } = charge;
  if (!extended) return ledger;
  const { suspensions, postedInterest } = accountOf(ledger, charge).history;
  const older = suspensions.findLast(({ date }) => date < extended.on);
  const receipts = new Set(charge.receipts.map(({ id }) => id));
  const kept = sumOf(
    postedInterest.filter(
      ({ date, sourceId }) =>
        date === extended.on && !receipts.has(sourceId ?? "") && !sourceId?.startsWith("credit:"),
    ),
  );
  const row: Charge = {
    ...charge,
    due,
    extended: older
      ? { on: older.date, owed: Math.max(0, extended.owed - kept), from: older.newDueDate }
      : null,
    settled: charge.settled && {
      ...charge.settled,
      pending: Math.max(0, charge.settled.pending - kept),
    },
  };
  return { ...ledger, charges: ledger.charges.map((item) => (item.id === row.id ? row : item)) };
}
