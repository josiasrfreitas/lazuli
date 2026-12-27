import { accountOf, owedToday, type LedgerEnrollment } from "@lazuli/domain/student-ledger";
import { pastDueInstallmentIds, type SelectedContract } from "./contracts-select.js";
import type { FinanceDatabase } from "./shared.js";
import { readStudentLedgers } from "./student-ledger.js";

/** The enrollment a contract belongs to, told as on the student page. */
export type ContractEnrollment = Pick<
  LedgerEnrollment,
  "id" | "start" | "end" | "endedOn" | "agreed" | "classes"
>;
export type EnrollmentOfContract = {
  enrollment: ContractEnrollment | null;
  overdueTodayCents: number;
};

/**
 * Asks the student page's own reading, once per student: which contract is of which enrollment, and
 * with which classes, is decided there and nowhere else.
 */
export async function enrollmentsByContract(
  database: FinanceDatabase,
  { contracts, now }: { contracts: readonly SelectedContract[]; now: Date },
): Promise<Map<string, EnrollmentOfContract>> {
  const told = new Map<string, EnrollmentOfContract>();
  if (contracts.length === 0) return told;
  const pastDue = new Map(
    contracts.map((row) => [row.id, new Set(pastDueInstallmentIds(row, now))] as const),
  );
  const studentIds = [...new Set(contracts.map((row) => row.student.id))];
  const chargeIds = [...pastDue.values()].flatMap((ids) => [...ids]);
  for (const ledger of await readStudentLedgers(database, { studentIds, chargeIds, now }))
    for (const row of ledger.enrollments) {
      const late = row.contractId === null ? undefined : pastDue.get(row.contractId);
      if (!row.contractId || !late) continue;
      const { id, start, end, endedOn, agreed, classes } = row;
      told.set(row.contractId, {
        enrollment: { id, start, end, endedOn, agreed, classes },
        overdueTodayCents: ledger.charges
          .filter((charge) => late.has(charge.id))
          .reduce((sum, charge) => sum + owedToday(accountOf(ledger, charge), ledger.today), 0),
      });
    }
  return told;
}
