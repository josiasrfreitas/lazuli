import { receivedOf, type Charge, type LedgerKind } from "@lazuli/domain/student-ledger";
import { termsIn } from "./sheet-fix";
import { isFree, leftOf, onTimeCents, tuitionIn, type SheetState } from "./sheet-state";

export type SheetTotals = {
  tuition: number;
  count: number;
  byTotal?: boolean;
  /** `open` is still without its amount, so it is not in the total yet. */
  extras: { id: string; kind: LedgerKind; name: string; cents: number; open: boolean }[];
  total: number;
  onTime: number;
  received: number;
  missing: number;
  /** A full scholarship, which is not the same as nothing written yet. */
  free: boolean;
};
type Kind = { onTime: boolean };
/** Each one stops at nothing: a discount is never money the school owes. */
function sumOf(state: SheetState, rows: readonly Charge[], { onTime }: Kind): number {
  return rows.reduce((all, row) => {
    const terms = termsIn(state, row);
    return all + onTimeCents(row, onTime ? terms : { ...terms, punctuality: null });
  }, 0);
}
export function sheetTotals(state: SheetState): SheetTotals {
  const active = state.rows.filter(({ canceled }) => !canceled);
  const tuition = tuitionIn(state.rows);
  return {
    tuition: sumOf(state, tuition, { onTime: false }),
    count: tuition.length,
    byTotal: state.byTotal,
    extras: active
      .filter(({ kind }) => kind !== "TUITION")
      .map(({ id, kind, description, cents }) => ({
        id,
        kind,
        name: description,
        cents,
        open: cents === 0 && !(id in state.gifts),
      })),
    total: sumOf(state, active, { onTime: false }),
    onTime: sumOf(state, active, { onTime: true }),
    received: active.reduce((all, row) => all + receivedOf(row), 0),
    missing: active.reduce((all, row) => all + leftOf(row, state), 0),
    free: isFree(state) && tuition.length === 0,
  };
}
