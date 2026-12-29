import { onlyTermsMoved, rebased } from "./rebase.js";
import { sameFacts } from "./same-facts.js";
import type { Charge, LedgerEnrollment, LedgerFacts } from "./types.js";

export { sameFacts } from "./same-facts.js";

export type Pair<T> = { id: string; before: T | null; after: T | null };
/** One saved change with both sides, so it can be read, undone and redone at any time. */
export type LedgerChange = {
  id: string;
  at: string;
  text: string;
  /** Why its one-off discount was given, when somebody said it. */
  discountReason?: string | null | undefined;
  undone: boolean;
  enrollments: Pair<LedgerEnrollment>[];
  charges: Pair<Charge>[];
};
/** A contract edited outside the list of changes, which nothing here undoes. */
export type ContractEdit = {
  enrollmentId: string;
  at: string;
  on: string;
  /** The unpaid installments that took the new terms; null when the terms stayed. */
  terms: "ALL" | "UPCOMING" | null;
};
export type RecordedLedger = LedgerFacts & {
  changes: LedgerChange[];
  details?: { contractEdits?: ContractEdit[] | undefined };
};

function pairs<T extends { id: string }>(before: readonly T[], after: readonly T[]): Pair<T>[] {
  const [was, is] = [before, after].map((rows) => new Map(rows.map((row) => [row.id, row])));
  return [...new Set([...(was?.keys() ?? []), ...(is?.keys() ?? [])])]
    .map((id) => ({ id, before: was?.get(id) ?? null, after: is?.get(id) ?? null }))
    .filter((pair) => !sameFacts(pair.before, pair.after));
}

export function changesBetween(
  before: LedgerFacts,
  after: LedgerFacts,
): Pick<LedgerChange, "charges" | "enrollments"> {
  return {
    charges: pairs(before.charges, after.charges),
    enrollments: pairs(before.enrollments, after.enrollments),
  };
}

function put<T extends { id: string }>(
  rows: readonly T[],
  { id, value }: { id: string; value: T | null },
): T[] {
  if (!value) return rows.filter((row) => row.id !== id);
  return rows.some((row) => row.id === id)
    ? rows.map((row) => (row.id === id ? value : row))
    : [...rows, value];
}

function flipRows<T extends { id: string }>(
  rows: readonly T[],
  { list, undone }: { list: readonly Pair<T>[]; undone: boolean },
): { rows: T[]; done: Pair<T>[] } {
  const now = new Map(rows.map((row) => [row.id, row]));
  // What was changed again later stays as it is now.
  const done = list.filter((pair) =>
    sameFacts(now.get(pair.id) ?? null, undone ? pair.before : pair.after),
  );
  let next = [...rows];
  for (const pair of done)
    next = put(next, { id: pair.id, value: undone ? pair.after : pair.before });
  return { rows: next, done };
}

/** Whether the terms of an enrollment became others after a change was saved. */
export function termsMovedSince(
  ledger: RecordedLedger,
  { change, enrollmentId }: { change: LedgerChange; enrollmentId: string },
): boolean {
  const later = ledger.changes.slice(ledger.changes.indexOf(change) + 1);
  return (
    (ledger.details?.contractEdits ?? []).some(
      (edit) => edit.terms && edit.enrollmentId === enrollmentId && edit.at > change.at,
    ) ||
    later.some(({ enrollments }) =>
      enrollments.some(
        // One that only came or left, as with a wrong record, had no other terms.
        ({ id, before, after }) =>
          id === enrollmentId && before && after && !sameFacts(before.rules, after.rules),
      ),
    )
  );
}

/** Whether an edition since then gave new terms to the unpaid installments of this date. */
const reachedByEdit = (
  ledger: RecordedLedger,
  { change, to }: { change: LedgerChange; to: Charge },
): boolean =>
  (ledger.details?.contractEdits ?? []).some(
    ({ enrollmentId, at, on, terms }) =>
      enrollmentId === to.enrollmentId &&
      at > change.at &&
      (terms === "ALL" || (terms === "UPCOMING" && to.due >= on)),
  );

const chargeIn = ({ charges }: LedgerFacts, id: string): Charge | null =>
  charges.find((row) => row.id === id) ?? null;
/** The two sides in the order the change goes: from what it leaves to what it brings. */
const directed = <T>({ undone }: LedgerChange, [before, after]: [T, T]): [T, T] =>
  undone ? [before, after] : [after, before];

type Charges<T> = { ledger: T; done: Pair<Charge>[] };
/** The charges go back one by one; under other terms by now, with these worked out again. */
function flipCharges<T extends RecordedLedger>(ledger: T, change: LedgerChange): Charges<T> {
  let next = ledger;
  const done: Pair<Charge>[] = [];
  for (const pair of change.charges) {
    const [left, to] = directed(change, [pair.before, pair.after]);
    const now = chargeIn(next, pair.id);
    const isSame = sameFacts(now, left);
    const isRebased =
      now !== null &&
      left !== null &&
      to !== null &&
      (isSame
        ? termsMovedSince(ledger, { change, enrollmentId: now.enrollmentId ?? "" })
        : onlyTermsMoved(now, left));
    // What was changed again later stays as it is now.
    if (!isSame && !isRebased) continue;
    next = isRebased
      ? rebased(next, { left, to, isReached: reachedByEdit(ledger, { change, to }) })
      : { ...next, charges: put(next.charges, { id: pair.id, value: to }) };
    // The same turn takes both back to the order they are kept in.
    const [before, after] = directed(change, [now, chargeIn(next, pair.id)]);
    done.push({ id: pair.id, before, after });
  }
  return { ledger: next, done };
}

/** Undoes a change, or redoes one that was undone. */
export function flipChange<T extends RecordedLedger>(ledger: T, changeId: string): T {
  const change = ledger.changes.find(({ id }) => id === changeId);
  if (!change) return ledger;
  const enrollments = flipRows(ledger.enrollments, {
    list: change.enrollments,
    undone: change.undone,
  });
  const charges = flipCharges({ ...ledger, enrollments: enrollments.rows }, change);
  // A partial undo keeps only what it reversed, so redoing brings back exactly that.
  const flipped: LedgerChange = {
    ...change,
    undone: !change.undone,
    charges: charges.done,
    enrollments: enrollments.done,
  };
  return {
    ...charges.ledger,
    enrollments: charges.ledger.enrollments.toSorted((left, right) =>
      left.start.localeCompare(right.start),
    ),
    changes: ledger.changes.map((item) => (item.id === changeId ? flipped : item)),
  };
}
/** Goes back to how everything was before this change, newest first. */
export function rewindTo<T extends RecordedLedger>(ledger: T, changeId: string): T {
  const from = ledger.changes.findIndex(({ id }) => id === changeId);
  if (from === -1) return ledger;
  let next = ledger;
  for (const change of ledger.changes.slice(from).toReversed())
    if (!change.undone) next = flipChange(next, change.id);
  return next;
}
