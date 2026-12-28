import { settledFrom } from "../settlement-receipt.js";
import { accountOf, balanceOf, nextRecordedAt } from "./account.js";
import { creditOf, expectedOn, isPaid, takesMoney } from "./charges.js";
import { resettleCredits, type CreditUse } from "./credits.js";
import { lastOnTime } from "./dates.js";
import { termOf } from "./terms.js";
import type { Charge, ClassStay, LedgerEnrollment, LedgerFacts } from "./types.js";

export type ClosingReason = "COMPLETED" | "DROPPED" | "SUSPENDED" | "MISTAKE";
/** A class the student leaves on that day; without a day, an entry that will not happen. */
export type Leaving = { stayId: string; on: string | null };
/** What leaving a class depends on, for one the student is in or is set to start. */
export type OpenStay = {
  /** The first day the student can leave, after the last class attended. */
  leavesFrom: string;
  /** It has not started yet. */
  scheduled: boolean;
  attended: boolean;
  /** Entries in other classes that were scheduled as a move out of this one. */
  entries: string[];
};
/** All of them, with the rest of the ones paid in part; none; or only the ones with these ids. */
type Fate = "cancel" | "keep" | readonly string[];

export type Closing = {
  enrollmentId: string;
  on: string;
  overdue: Fate;
  coming: Fate;
  /** The agreed fee for leaving, as a charge of its own; due on the last day unless it says so. */
  fee: { id: string; cents: number; description: string; due?: string } | null;
  /** One charge with its own date that takes the place of these, and of the credit they had. */
  joined?: {
    id: string;
    /** What it asks for, with that credit already taken off. */
    cents: number;
    description: string;
    due: string;
    chargeIds: readonly string[];
  } | null;
  leaving?: readonly Leaving[];
};

/** Unpaid charges on each side of the day the enrollment ends. */
export function unpaidAround(
  charges: readonly Charge[],
  { enrollmentId, on }: { enrollmentId: string; on: string },
): { overdue: Charge[]; coming: Charge[] } {
  const unpaid = charges.filter(
    (row) => row.enrollmentId === enrollmentId && !isPaid(row) && !row.canceled,
  );
  return {
    overdue: unpaid.filter((row) => lastOnTime(row.due) < on),
    coming: unpaid.filter((row) => lastOnTime(row.due) >= on),
  };
}

type Owed = { charge: Charge; cents: number };
/** The same, with what is still open of the ones paid in part, and what each one asks for that day. */
export function owedAround(
  ledger: LedgerFacts,
  { enrollmentId, on }: { enrollmentId: string; on: string },
): { overdue: Owed[]; coming: Owed[] } {
  const owed = ledger.charges.flatMap((charge) => {
    if (charge.enrollmentId !== enrollmentId) return [];
    const account = accountOf(ledger, charge);
    return takesMoney(account) ? [{ charge, cents: expectedOn(account, on).total }] : [];
  });
  return {
    overdue: owed.filter(({ charge }) => lastOnTime(charge.due) < on),
    coming: owed.filter(({ charge }) => lastOnTime(charge.due) >= on),
  };
}

/** The classes chosen, each on the first day possible, with the entries that fall with them. */
export function leavingOn(
  stays: Readonly<Record<string, OpenStay>>,
  { chosen, on }: { chosen: readonly string[]; on: string },
): Leaving[] {
  const leaving = new Map<string, string | null>();
  for (const id of chosen) {
    const stay = stays[id];
    if (!stay) continue;
    const day = on > stay.leavesFrom ? on : stay.leavesFrom;
    leaving.set(id, stay.scheduled ? null : day);
    for (const entry of stay.entries) leaving.set(entry, null);
  }
  return [...leaving].map(([stayId, day]) => ({ stayId, on: day }));
}

function withoutStays(
  enrollments: readonly LedgerEnrollment[],
  leaving: readonly Leaving[],
): LedgerEnrollment[] {
  const days = new Map(leaving.map(({ stayId, on }) => [stayId, on]));
  const left = (stay: ClassStay): ClassStay[] => {
    const on = days.get(stay.id);
    if (on === undefined) return [stay];
    return on === null ? [] : [{ ...stay, to: on }];
  };
  return enrollments.flatMap((row) => {
    if (!row.classes.some(({ id }) => days.has(id))) return [row];
    const classes = row.classes.flatMap((stay) => left(stay));
    // An enrollment that was only a class still to start goes with it.
    const wasOnlyThat = row.classes.length === 1 && row.classes[0]!.id === row.id;
    return classes.length === 0 && wasOnlyThat ? [] : [{ ...row, classes }];
  });
}

/** What was paid stays paid, and nobody asks for the rest. */
function forgiveRest<T extends LedgerFacts>(
  ledger: T,
  { charge, on }: { charge: Charge; on: string },
): T {
  const account = accountOf(ledger, charge);
  const rest = balanceOf(account);
  if (rest <= 0) return ledger;
  const { history } = account;
  const timeline = {
    ...history,
    principalAdjustments: [
      ...history.principalAdjustments,
      {
        date: on,
        amountCents: -rest,
        recordedAt: nextRecordedAt(history),
        mark: "forgiven" as const,
      },
    ],
  };
  const settled = settledFrom(timeline, charge.receipts);
  return {
    ...ledger,
    charges: ledger.charges.map((row) => (row.id === charge.id ? { ...row, settled } : row)),
    timelines: { ...ledger.timelines, [charge.id]: timeline },
  };
}

function newCharge(
  enrollmentId: string,
  row: Pick<Charge, "id" | "cents" | "description" | "due" | "past"> &
    Partial<Pick<Charge, "credits">>,
): Charge {
  return {
    credits: [],
    ...row,
    kind: "OTHER",
    enrollmentId,
    own: {},
    receipts: [],
    settled: null,
    extended: null,
    canceled: false,
  };
}

type Sides<T> = { overdue: T[]; coming: T[] };
const chosenIn = (
  unpaid: Sides<Charge>,
  { owed, closing, side }: { owed: Sides<Owed>; closing: Closing; side: keyof Sides<never> },
): string[] => {
  const fate = closing[side];
  if (typeof fate !== "string") return [...fate];
  if (fate === "keep") return [];
  return [...unpaid[side].map(({ id }) => id), ...owed[side].map(({ charge }) => charge.id)];
};

/** The unpaid charges that the ending does away with, and the ones whose rest it forgives. */
function chosenCharges(ledger: LedgerFacts, closing: Closing): Charge[] {
  const { enrollmentId, on, joined } = closing;
  const unpaid = unpaidAround(ledger.charges, { enrollmentId, on });
  const owed = owedAround(ledger, { enrollmentId, on });
  const chosen = new Set([
    ...chosenIn(unpaid, { owed, closing, side: "overdue" }),
    ...chosenIn(unpaid, { owed, closing, side: "coming" }),
    ...(joined?.chargeIds ?? []),
  ]);
  return ledger.charges.filter(
    (row) => chosen.has(row.id) && row.enrollmentId === enrollmentId && !row.canceled,
  );
}

/** The one that takes the place of others has their credit, which it asks for less of. */
function chargesForLeaving(closing: Closing, credits: Charge["credits"]): Charge[] {
  const { enrollmentId, on, fee, joined } = closing;
  const added: Charge[] = [];
  if (joined && joined.cents > 0) {
    const { id, description, due } = joined;
    const cents = joined.cents + creditOf({ credits });
    added.push(newCharge(enrollmentId, { id, cents, description, due, past: false, credits }));
  }
  if (fee && fee.cents > 0) added.push(newCharge(enrollmentId, { due: on, ...fee, past: true }));
  return added;
}

/** An enrollment made from a class alone has the dates of that class, also when it is left. */
export const followsClass = (
  { id, contractId }: Pick<LedgerEnrollment, "id" | "contractId">,
  { on, leaving = [] }: { on: string; leaving?: readonly Leaving[] },
): boolean => contractId === null && leaving.some((row) => row.stayId === id && row.on === on);

export function closeEnrollment<T extends LedgerFacts>(
  ledger: T,
  closing: Closing,
): { ledger: T; canceled: number; credit: CreditUse } {
  const { enrollmentId, on, joined } = closing;
  const gone = chosenCharges(ledger, closing);
  let next = ledger;
  for (const row of gone) if (isPaid(row)) next = forgiveRest(next, { charge: row, on });
  const canceled = new Set(gone.filter((row) => !isPaid(row)).map(({ id }) => id));
  const taken = new Set(joined && joined.cents > 0 ? joined.chargeIds : []);
  const givesCredit = ({ id }: Charge): boolean => taken.has(id) && canceled.has(id);
  const withoutTaken = (row: Charge): Charge => (givesCredit(row) ? { ...row, credits: [] } : row);
  const credits = gone.filter((row) => givesCredit(row)).flatMap((row) => row.credits);
  const after = {
    ...next,
    charges: [
      ...next.charges.map((row) =>
        canceled.has(row.id) ? { ...withoutTaken(row), canceled: true } : row,
      ),
      ...chargesForLeaving(closing, credits),
    ],
    enrollments: withoutStays(ledger.enrollments, closing.leaving ?? []).map((item) =>
      item.id === enrollmentId
        ? { ...item, endedOn: on, ...(followsClass(item, closing) && { end: on }) }
        : item,
    ),
  };
  const before = { ...ledger, charges: ledger.charges.map((row) => withoutTaken(row)) };
  const settled = resettleCredits({ before, after }, enrollmentId);
  return { ledger: settled.ledger, canceled: gone.length, credit: settled.use };
}

/** Out of the enrollment, a paid tuition only keeps the discount that did not depend on the day. */
function onItsOwn(row: Charge, enrollment: LedgerEnrollment | undefined): Charge {
  if (row.kind !== "TUITION") return { ...row, enrollmentId: null };
  const discount = termOf({ charge: row, enrollment }, "discount");
  return { ...row, enrollmentId: null, own: discount ? { discount } : {} };
}

/** A wrong record leaves; the money that came in stays with the student. */
export function removeEnrollment<T extends LedgerFacts>(
  ledger: T,
  { enrollmentId, leaving = [] }: { enrollmentId: string; leaving?: readonly Leaving[] },
): T {
  const enrollment = ledger.enrollments.find(({ id }) => id === enrollmentId);
  return {
    ...ledger,
    charges: ledger.charges.flatMap((row) => {
      if (row.enrollmentId !== enrollmentId) return [row];
      return isPaid(row) ? [onItsOwn(row, enrollment)] : [];
    }),
    enrollments: withoutStays(
      ledger.enrollments.filter(({ id }) => id !== enrollmentId),
      leaving,
    ),
  };
}

/**
 * The student's situation once the enrollment ended, or null when it stays as it is: another
 * enrollment in force or a class still attended keeps them, and a wrong record says nothing.
 */
export function statusAfterClosing(
  after: { enrollments: readonly LedgerEnrollment[]; otherStays?: readonly ClassStay[] },
  input: { enrollmentId: string; reason: ClosingReason; status: string; today: string },
): Exclude<ClosingReason, "MISTAKE"> | null {
  const { enrollmentId, reason, status, today } = input;
  if (reason === "MISTAKE" || status === "COMPLETED" || status === reason) return null;
  const inClass = [
    ...after.enrollments.flatMap(({ classes }) => classes),
    ...(after.otherStays ?? []),
  ].some(({ to }) => to === null || to > today);
  const inForce = after.enrollments.some(
    ({ id, endedOn, end, agreed, classes }) =>
      id !== enrollmentId && !endedOn && end >= today && (agreed || classes.length === 0),
  );
  return inClass || inForce ? null : reason;
}

type Ending = { id: string; undone: boolean; before: string; after: string };
/**
 * The situation undoing would bring the student back to, or null when it stays as it is: someone
 * chose another one since. `since` undoes every ending after this one too.
 */
export function statusAfterUndoing(
  /** The changes that moved the situation, oldest first. */
  endings: readonly Ending[],
  { changeId, status, since }: { changeId: string; status: string; since: boolean },
): string | null {
  const from = endings.findIndex(({ id }) => id === changeId);
  if (from === -1) return null;
  const undoing = since ? endings.slice(from) : [endings[from]!];
  let next = status;
  for (const { undone, before, after } of undoing.toReversed())
    if (!undone && next === after) next = before;
  return next === status ? null : next;
}
