import type { SettlementHistory } from "../settlement-corrections.js";
import type { SettlementPayment } from "../payment-settlement.js";
import { accountOf, isTermEntry, sumOf } from "./account.js";
import { giveMoreTime, isPaid, takesMoney } from "./charges.js";
import { lastOnTime } from "./dates.js";
import type { Charge, LedgerFacts } from "./types.js";

type Sides<T> = { before: T; after: T };

/**
 * An overdue charge that goes to a day ahead has two readings with different money: the school gave
 * more time, and the interest so far stays owed, or the date was wrong, and nothing was ever late.
 * One that already had more time and is overdue again is asked the same.
 */
export function asksWhy(
  ledger: LedgerFacts,
  { charge, due, today }: { charge: Charge; due: string; today: string },
): boolean {
  if (due <= today || lastOnTime(charge.due) >= today) return false;
  return takesMoney(accountOf(ledger, charge));
}

/** The charges that changed date and could mean either thing. */
export function askedCharges({ before, after }: Sides<LedgerFacts>, today: string): Charge[] {
  const now = new Map(after.charges.map((row) => [row.id, row]));
  return before.charges.filter((row) => {
    const due = now.get(row.id)?.due ?? row.due;
    return due !== row.due && asksWhy(before, { charge: row, due, today });
  });
}

/** Of what only changed date, turns into more time every charge that was overdue. */
export function asMoreTime<T extends LedgerFacts>({ before, after }: Sides<T>, today: string): T {
  let next: T = { ...after, timelines: after.timelines ?? before.timelines };
  for (const { id, due, extended, settled } of askedCharges({ before, after }, today)) {
    const row = after.charges.find((item) => item.id === id);
    if (!row) continue;
    // What was agreed before stands, and so does what was already received.
    const timeline = before.timelines?.[id];
    if (timeline) next = { ...next, timelines: { ...next.timelines, [id]: timeline } };
    next = giveMoreTime(next, { charge: { ...row, due, extended, settled }, due: row.due, today });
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

/** What is left of the agreements once the newest one is out of the history. */
function agreedBefore(
  history: SettlementHistory,
  { on, isTerm, due }: { on: string; isTerm: (row: SettlementPayment) => boolean; due: string },
): Charge["extended"] {
  const terms = [...history.postedInterest, ...history.chargeAdjustments].filter((row) =>
    isTerm(row),
  );
  const last = [...history.suspensions, ...terms]
    .map(({ date }) => date)
    .filter((date) => date <= on)
    .toSorted()
    .at(-1);
  if (last === undefined) return null;
  const forgiven = -sumOf(terms.filter((row) => row.date === last && row.amountCents < 0));
  return {
    on: last,
    owed: Math.max(0, sumOf(terms)),
    from: last > due ? last : due,
    ...(forgiven > 0 && { forgiven }),
  };
}

/**
 * Takes back the newest agreement: the date there was before it, without the interest it kept nor
 * what it gave up. Its record tells it from another one of the same day.
 */
export function takeTimeBack<T extends LedgerFacts>(
  ledger: T,
  { charge, back }: { charge: Charge; back: string | { id: string; previousDue: string } },
): T {
  const { extended } = charge;
  if (!extended) return ledger;
  const { history } = accountOf(ledger, charge);
  const [due, id] = typeof back === "string" ? [back, null] : [back.previousDue, back.id];
  const isTerm = isTermEntry(history);
  const isNewest = (row: SettlementPayment): boolean =>
    isTerm(row) && row.date === extended.on && (id === null || row.sourceId === id);
  const kept = sumOf(
    [...history.postedInterest, ...history.chargeAdjustments].filter((row) => isNewest(row)),
  );
  const suspensions =
    id === null
      ? history.suspensions.filter(({ date }) => date < extended.on)
      : history.suspensions.slice(0, due === charge.due ? undefined : -1);
  const timeline: SettlementHistory = {
    ...history,
    suspensions,
    postedInterest: history.postedInterest.filter((row) => !isNewest(row)),
    chargeAdjustments: history.chargeAdjustments.filter((row) => !isNewest(row)),
  };
  const row: Charge = {
    ...charge,
    due,
    extended: agreedBefore(timeline, { on: extended.on, isTerm, due }),
    settled: charge.settled && {
      ...charge.settled,
      pending: Math.max(0, charge.settled.pending - kept),
    },
  };
  return {
    ...ledger,
    charges: ledger.charges.map((item) => (item.id === row.id ? row : item)),
    timelines: { ...ledger.timelines, [row.id]: timeline },
  };
}

type Redated = { charge: Charge; due: string };
/** Without any of its agreements, as if the date had always been this one. */
function neverAgreed(ledger: LedgerFacts, { charge, due }: Redated): Charge {
  const { history } = accountOf(ledger, charge);
  const isTerm = isTermEntry(history);
  const kept = sumOf(
    [...history.postedInterest, ...history.chargeAdjustments].filter((row) => isTerm(row)),
  );
  return {
    ...charge,
    due,
    extended: null,
    settled: charge.settled && {
      ...charge.settled,
      pending: Math.max(0, charge.settled.pending - kept),
    },
  };
}

/**
 * The date was typed wrong. More time already given now lasts until the new one; no agreement can
 * end before the day it was made, so with an older date there was none.
 */
export function withDue(ledger: LedgerFacts, { charge: row, due }: Redated): Charge {
  const { ofDay: _held, ...charge } = row;
  const { extended } = charge;
  if (due === charge.due) return row;
  if (!extended) return { ...charge, due };
  if (due <= extended.on) return neverAgreed(ledger, { charge, due });
  return { ...charge, due, extended: { ...extended, from: due } };
}
