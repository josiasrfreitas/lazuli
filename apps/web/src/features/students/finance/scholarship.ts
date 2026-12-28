import type { LedgerEnrollment } from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";

const FULL = 100;

/** As the contract says, whatever was charged over it since: a tuition is an exception to it. */
export function hasFullScholarship(
  { details }: Pick<StudentLedger, "details">,
  enrollment: LedgerEnrollment | null,
): boolean {
  return enrollment !== null && details.contracts[enrollment.id]?.scholarshipPct === FULL;
}
