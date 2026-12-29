import { averageInstallment, splitPrincipal } from "@lazuli/domain";
import type { Charge, LedgerEnrollment } from "@lazuli/domain/student-ledger";
import { isKept } from "./sheet-fix";
import {
  followingTerms,
  replan,
  reshape,
  isFree,
  tuitionIn,
  withTerms,
  type SheetState,
} from "./sheet-state";

/**
 * The tuition is agreed by the month, where every installment is the same, or by the total of the
 * course, which is always what the installments add up to. By total, `monthly` is only their
 * average, which the terms are over.
 */
export const totalOf = (state: Pick<SheetState, "rows">): number =>
  tuitionIn(state.rows).reduce((sum, { cents }) => sum + cents, 0);
/** Amounts written one by one: other than what dividing their total would give. */
export function isUneven(state: Pick<SheetState, "rows">): boolean {
  const rows = tuitionIn(state.rows);
  if (rows.length === 0) return false;
  const equal = splitPrincipal(totalOf(state), rows.length);
  return rows.some(({ cents }, index) => cents !== equal[index]);
}

/** What names a charge of the sheet: a course agreed by its total has installments, not months. */
export const namesIn = ({
  id,
  byTotal,
}: SheetState): { enrollments: Pick<LedgerEnrollment, "id" | "byTotal">[] } => ({
  enrollments: [{ id, ...(byTotal && { byTotal }) }],
});

const isApart = (state: SheetState, row: Charge): boolean =>
  (!state.byTotal || state.wasMonthly !== null) &&
  (isKept(state, row) || Boolean(state.fix?.apart.includes(row.id)));

const monthlyBefore = ({ byTotal, wasMonthly, monthly }: SheetState): number | null =>
  byTotal ? (wasMonthly ?? null) : monthly;
/** On record, an amount of the past or of its own does not make a total of a monthly contract. */
const staysAsRecorded = (state: SheetState, told: readonly Charge[]): boolean =>
  Boolean(state.fix) && (isFree(state) || (!state.byTotal && told.length === 0));

/**
 * After an installment changed at the right, came in or went out, the left says the same: with
 * amounts that differ it becomes the total. Back to how it was, the monthly amount is back too.
 */
export function followingRows(state: SheetState): SheetState {
  const { byTotal, monthly } = state;
  const rows = tuitionIn(state.rows);
  const told = rows.filter((row) => !isApart(state, row));
  if (staysAsRecorded(state, told)) return state;
  const every = (cents: number): boolean => told.every((row) => row.cents === cents);
  const before = monthlyBefore(state);
  if (rows.length === 0) return { ...state, byTotal: false, monthly: before ?? monthly };
  if ((before !== null || !byTotal) && every(before ?? 0))
    return { ...state, byTotal: false, monthly: before, wasMonthly: null };
  return {
    ...state,
    byTotal: true,
    wasMonthly: before,
    monthly: averageInstallment(totalOf(state), rows.length) || null,
  };
}

/** On record and already due or paid, an installment keeps its amount whatever the total becomes. */
export const keptIn = (state: SheetState): number =>
  tuitionIn(state.rows)
    .filter((row) => isKept(state, row))
    .reduce((sum, { cents }) => sum + cents, 0);

/** Another total, in equal parts and the cents left over in the last. Null when it does not fit. */
export function withTotal(state: SheetState, total: number): SheetState | null {
  const tuition = tuitionIn(state.rows);
  const open = tuition.filter((row) => !isKept(state, row));
  const left = total - keptIn(state);
  if (open.length < tuition.length && left < open.length) return null;
  if (open.length === 0) return left === 0 ? state : null;
  const amounts = splitPrincipal(left, open.length);
  const cents = new Map(open.map(({ id }, index) => [id, amounts[index] ?? 0]));
  const monthly = averageInstallment(total, tuition.length) || null;
  const rows = state.rows.map((row) => {
    const amount = cents.get(row.id);
    return amount === undefined || amount === row.cents
      ? row
      : reshape(row, { patch: { cents: amount }, scope: state });
  });
  return withTerms(
    { ...state, byTotal: true, wasMonthly: null, monthly, rows },
    followingTerms(state, monthly ?? 0),
  );
}

/** Another number of installments: of the same amount by the month, of the same total by it. */
export function recounted(
  state: SheetState,
  { count, first }: { count: number; first: string },
): SheetState {
  const next = replan(state, { first, count });
  const known = tuitionIn(state.rows).length;
  if (!state.byTotal || known === count) return next;
  // With no installment left, the average is all that is known of the total.
  const total = known > 0 ? totalOf(state) : (state.monthly ?? 0) * count;
  return count === 0 ? next : (withTotal(next, total) ?? next);
}

/** The same installments, told by what they add up to. */
export function toTotal(state: SheetState): SheetState {
  const count = tuitionIn(state.rows).length;
  const monthly = averageInstallment(totalOf(state), count) || state.monthly;
  return { ...state, byTotal: true, wasMonthly: null, monthly };
}
/** By the month every installment is the same: the amount from before, or their average. */
export function toMonthly(state: SheetState): SheetState {
  const monthly = state.wasMonthly ?? state.monthly;
  const same = new Set(tuitionIn(state.rows).filter((row) => !isKept(state, row)));
  return {
    ...state,
    byTotal: false,
    wasMonthly: null,
    monthly,
    rows: state.rows.map((row) =>
      same.has(row) && row.cents !== monthly
        ? reshape(row, { patch: { cents: monthly ?? 0 }, scope: state })
        : row,
    ),
  };
}
