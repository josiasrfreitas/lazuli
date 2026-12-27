import type { Charge, LedgerEnrollment, LedgerFacts } from "./types.js";

export type Pair<T> = { id: string; before: T | null; after: T | null };
/** One saved change with both sides, so it can be read, undone and redone at any time. */
export type LedgerChange = {
  id: string;
  at: string;
  text: string;
  undone: boolean;
  enrollments: Pair<LedgerEnrollment>[];
  charges: Pair<Charge>[];
};
export type RecordedLedger = LedgerFacts & { changes: LedgerChange[] };

/** Equal in content; the order of the keys and an absent value never make a difference. */
export function sameFacts(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = new Map<string, unknown>(Object.entries(a));
  const right = new Map<string, unknown>(Object.entries(b));
  return [...new Set([...left.keys(), ...right.keys()])].every((key) =>
    sameFacts(left.get(key), right.get(key)),
  );
}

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

function put<T extends { id: string }>(rows: readonly T[], id: string, value: T | null): T[] {
  if (!value) return rows.filter((row) => row.id !== id);
  return rows.some((row) => row.id === id)
    ? rows.map((row) => (row.id === id ? value : row))
    : [...rows, value];
}

function flipRows<T extends { id: string }>(
  rows: readonly T[],
  list: readonly Pair<T>[],
  undone: boolean,
): { rows: T[]; done: Pair<T>[] } {
  const now = new Map(rows.map((row) => [row.id, row]));
  // What was changed again later stays as it is now.
  const done = list.filter((pair) =>
    sameFacts(now.get(pair.id) ?? null, undone ? pair.before : pair.after),
  );
  let next = [...rows];
  for (const pair of done) next = put(next, pair.id, undone ? pair.after : pair.before);
  return { rows: next, done };
}

/** Undoes a change, or redoes one that was undone. */
export function flipChange<T extends RecordedLedger>(ledger: T, changeId: string): T {
  const change = ledger.changes.find(({ id }) => id === changeId);
  if (!change) return ledger;
  const charges = flipRows(ledger.charges, change.charges, change.undone);
  const enrollments = flipRows(ledger.enrollments, change.enrollments, change.undone);
  // A partial undo keeps only what it reversed, so redoing brings back exactly that.
  const flipped: LedgerChange = {
    ...change,
    undone: !change.undone,
    charges: charges.done,
    enrollments: enrollments.done,
  };
  return {
    ...ledger,
    charges: charges.rows,
    enrollments: enrollments.rows.toSorted((a, b) => a.start.localeCompare(b.start)),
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
