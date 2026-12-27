import { isPaid, byDate, tuitionOf } from "./charges.js";
import {
  addMonths,
  dayOf,
  daysBetween,
  endAfter,
  fallsOn,
  monthKey,
  monthsBetween,
} from "./dates.js";
import { withDue } from "./redate.js";
import type { Charge, LedgerFacts } from "./types.js";

/**
 * The day of the month a sequence falls on. A date alone does not tell: 28/02 may be of the 31st,
 * and the others say so. The day most of them agree on; between two, the later.
 */
function usualDay(rows: readonly Charge[]): number {
  const days = [...new Set(rows.map(({ due }) => dayOf(due)))].toSorted(
    (left, right) => right - left,
  );
  const agreeing = (day: number): number => rows.filter(({ due }) => fallsOn(due, day)).length;
  return days.toSorted((left, right) => agreeing(right) - agreeing(left))[0] ?? 0;
}
/** In another month, on the day of its sequence; one that is out of it keeps its own. */
export function monthsAway(due: string, { months, day }: { months: number; day: number }): string {
  return addMonths(due, months, fallsOn(due, day) ? day : dayOf(due));
}

/** What an installment follows: the tuitions of its enrollment, or the others of the same thing. */
function sequenceOf(charges: readonly Charge[], row: Charge): Charge[] {
  return charges.filter(
    ({ kind, enrollmentId, description, canceled }) =>
      kind === row.kind &&
      enrollmentId === row.enrollmentId &&
      !canceled &&
      (kind === "TUITION" || description === row.description),
  );
}
export const dayOfSequence = (charges: readonly Charge[], row: Charge): number =>
  usualDay(sequenceOf(charges, row));

/**
 * Every due date when the first one goes to `first`: same distance in months, same new day. Without
 * a new day each one goes back to the day of the sequence, so 28/02 becomes 31/03.
 */
export function duesFrom(
  tuition: readonly Charge[],
  first: string,
  day = usualDay(tuition),
): Map<string, string> {
  const [start] = tuition;
  if (!start) return new Map();
  const months = monthsBetween(start.due, first);
  const sameDay =
    dayOf(start.due) === dayOf(first) || (fallsOn(start.due, day) && fallsOn(first, day));
  return new Map(
    tuition.map((row) => [
      row.id,
      sameDay ? monthsAway(row.due, { months, day }) : addMonths(row.due, months, dayOf(first)),
    ]),
  ).set(start.id, first);
}

/** The period goes along with the last installment, forward or back. */
export function withEndMoved<T extends LedgerFacts>(
  { before, after }: { before: LedgerFacts; after: T },
  enrollmentId: string | null,
): T {
  const lastOf = ({ charges }: LedgerFacts): string | undefined =>
    enrollmentId === null ? undefined : tuitionOf(charges, enrollmentId).at(-1)?.due;
  const [was, last] = [lastOf(before), lastOf(after)];
  if (was === undefined || last === undefined || was === last) return after;
  return {
    ...after,
    enrollments: after.enrollments.map((row) => {
      if (row.id !== enrollmentId || row.endedOn) return row;
      const end = row.end === was ? last : endAfter(row.end, monthsBetween(was, last));
      return { ...row, end: end < last ? last : end };
    }),
  };
}

/** The period always reaches the last installment; nobody has to remember to stretch it. */
export function stretched<T extends LedgerFacts>(ledger: T, enrollmentId: string | null): T {
  return {
    ...ledger,
    enrollments: ledger.enrollments.map((enrollment) => {
      if (enrollment.id !== enrollmentId || enrollment.endedOn) return enrollment;
      const last = tuitionOf(ledger.charges, enrollment.id).at(-1)?.due ?? "";
      return last > enrollment.end ? { ...enrollment, end: last } : enrollment;
    }),
  };
}

export type Postponed<T> = {
  ledger: T;
  /** How many installments move, counting the one that was changed. */
  count: number;
  from: string;
  to: string;
  end: string;
  /** Whether the period of the enrollment changed with them. */
  endMoved: boolean;
};
/**
 * A due date changes and the unpaid installments after it keep their distance. The period goes
 * along with the last one. Paid installments never move, nor one whose date was agreed on its own.
 */
export function postpone<T extends LedgerFacts>(
  ledger: T,
  move: { id: string; due: string; onlyThis?: boolean },
): Postponed<T> | null {
  const row = ledger.charges.find(({ id }) => id === move.id);
  const enrollment = ledger.enrollments.find(({ id }) => id === row?.enrollmentId);
  if (!row || !enrollment || row.kind !== "TUITION" || !move.due) return null;
  const tuition = tuitionOf(ledger.charges, enrollment.id);
  const after = move.onlyThis
    ? []
    : tuition.filter(
        (item) => item.id !== row.id && !isPaid(item) && !item.extended && item.due >= row.due,
      );
  const dues = duesFrom([row, ...after], move.due, usualDay(tuition));
  const charges = ledger.charges.map((item) =>
    withDue(ledger, item, dues.get(item.id) ?? item.due),
  );
  const next = withEndMoved({ before: ledger, after: { ...ledger, charges } }, enrollment.id);
  const end = next.enrollments.find(({ id }) => id === enrollment.id)?.end ?? enrollment.end;
  return {
    ledger: next,
    count: dues.size,
    from: row.due,
    to: move.due,
    end,
    endMoved: end !== enrollment.end,
  };
}

/**
 * The dates stay where they are; the installment, its amount and its payment take the place.
 * `ids` is the sequence on screen, already by date.
 */
export function reorder(
  rows: readonly Charge[],
  ids: readonly string[],
  move: { id: string; to: number },
): Charge[] {
  const from = ids.indexOf(move.id);
  const to = Math.max(0, Math.min(ids.length - 1, move.to));
  if (from === -1 || from === to) return [...rows];
  const byId = new Map(rows.map((row) => [row.id, row]));
  const order = ids.toSpliced(from, 1).toSpliced(to, 0, move.id);
  const dates = new Map(order.map((id, index) => [id, byId.get(ids[index] ?? "")?.due ?? ""]));
  // Two installments on the same day keep the order the person gave them.
  const queue = [...order];
  return rows.map((row) => {
    if (!dates.has(row.id)) return row;
    const id = queue.shift() ?? row.id;
    return { ...(byId.get(id) ?? row), due: dates.get(id) ?? row.due };
  });
}

/**
 * Which installment sits on each due date of a new plan. A payment goes to the date closest to
 * the day the money came in; an unpaid one goes to the same month. `undefined` is a new one.
 */
export function matchDues(
  tuition: readonly Charge[],
  dues: readonly string[],
): (Charge | undefined)[] {
  const paid = tuition.filter((row) => isPaid(row));
  const pairs = paid
    .flatMap((row) =>
      dues.map((due) => ({
        row,
        due,
        distance: Math.abs(daysBetween(due, row.receipts.at(-1)?.on ?? row.due)),
      })),
    )
    .toSorted((a, b) => a.distance - b.distance);
  const origin = new Map<string, Charge>();
  const placed = new Set<string>();
  for (const { row, due } of pairs) {
    if (placed.has(row.id) || origin.has(due)) continue;
    origin.set(due, row);
    placed.add(row.id);
  }
  for (const row of byDate(tuition.filter((item) => !isPaid(item)))) {
    const due = dues.find((item) => !origin.has(item) && monthKey(item) === monthKey(row.due));
    if (due) origin.set(due, row);
  }
  return dues.map((due) => origin.get(due));
}
