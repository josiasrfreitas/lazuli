import { priceAfterDiscountCents } from "@lazuli/domain";
import type { LedgerEnrollment } from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";

const FULL = 100;
const FARTHEST = 2;
/** Rounding hides a few cents of the amount before the scholarship. */
const NEAR = [0, 1, -1, FARTHEST, -FARTHEST];

/** The monthly amount before the scholarship that leaves exactly this one, or null. */
export function fullMonthly(monthly: number | null, pct: number): number | null {
  if (!monthly || pct >= FULL) return null;
  const about = Math.round(monthly / (1 - pct / FULL));
  return (
    NEAR.map((step) => about + step).find(
      (cents) => priceAfterDiscountCents(cents, pct) === monthly,
    ) ?? null
  );
}

/** As the contract says, whatever was charged over it since: a tuition is an exception to it. */
export function hasFullScholarship(
  { details }: Pick<StudentLedger, "details">,
  enrollment: LedgerEnrollment | null,
): boolean {
  return enrollment !== null && details.contracts[enrollment.id]?.scholarshipPct === FULL;
}
