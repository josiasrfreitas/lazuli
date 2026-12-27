import { isPaid } from "./charges.js";
import { resettleCredits, type CreditUse } from "./credits.js";
import { lastOnTime } from "./dates.js";
import type { Charge, LedgerFacts } from "./types.js";

export type Closing = {
  enrollmentId: string;
  on: string;
  overdue: "cancel" | "keep";
  coming: "cancel" | "keep";
  /** The agreed fee for leaving, as a charge of its own. */
  fee: { id: string; cents: number; description: string } | null;
};

/** Unpaid charges on each side of the day the enrollment ends. */
export function unpaidAround(
  charges: readonly Charge[],
  enrollmentId: string,
  on: string,
): { overdue: Charge[]; coming: Charge[] } {
  const unpaid = charges.filter(
    (row) => row.enrollmentId === enrollmentId && !isPaid(row) && !row.canceled,
  );
  return {
    overdue: unpaid.filter((row) => lastOnTime(row.due) < on),
    coming: unpaid.filter((row) => lastOnTime(row.due) >= on),
  };
}

export function closeEnrollment<T extends LedgerFacts>(
  ledger: T,
  closing: Closing,
): { ledger: T; canceled: number; credit: CreditUse } {
  const { enrollmentId, on, fee } = closing;
  const { overdue, coming } = unpaidAround(ledger.charges, enrollmentId, on);
  const gone = new Set([
    ...(closing.overdue === "cancel" ? overdue : []).map(({ id }) => id),
    ...(closing.coming === "cancel" ? coming : []).map(({ id }) => id),
  ]);
  const charges = ledger.charges.map((row) =>
    gone.has(row.id) ? { ...row, canceled: true } : row,
  );
  if (fee && fee.cents > 0)
    charges.push({
      ...fee,
      kind: "OTHER",
      enrollmentId,
      due: on,
      own: {},
      credits: [],
      receipts: [],
      settled: null,
      canceled: false,
      past: true,
    });
  const after = {
    ...ledger,
    charges,
    enrollments: ledger.enrollments.map((item) =>
      item.id === enrollmentId ? { ...item, endedOn: on } : item,
    ),
  };
  const settled = resettleCredits(ledger, after, enrollmentId);
  return { ledger: settled.ledger, canceled: gone.size, credit: settled.use };
}

/** A wrong record leaves; the money that came in stays with the student. */
export function removeEnrollment<T extends LedgerFacts>(ledger: T, enrollmentId: string): T {
  return {
    ...ledger,
    charges: ledger.charges.flatMap((row) => {
      if (row.enrollmentId !== enrollmentId) return [row];
      return isPaid(row) ? [{ ...row, enrollmentId: null }] : [];
    }),
    enrollments: ledger.enrollments.filter(({ id }) => id !== enrollmentId),
  };
}
