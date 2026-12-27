import { createHash } from "node:crypto";
import { accountOf, chargeStatus, owedToday } from "@lazuli/domain/student-ledger";
import type {
  LedgerCharge,
  LedgerEnrollment,
  PayerOpenCharge,
  PayerOpenChargesInput,
} from "@lazuli/validators";
import { readStudentLedger } from "./student-ledger.js";
import type { FinanceDatabase } from "./shared.js";

/** Changes with the charge and with the terms it follows, and with nothing else of the student. */
export function chargeVersion(charge: LedgerCharge, enrollment: LedgerEnrollment | null): string {
  const seen = { charge, rules: enrollment?.rules ?? null };
  return createHash("sha256").update(JSON.stringify(seen)).digest("hex");
}

/** What the same person still owes for other students, read only when a payment is registered. */
export async function payerOpenCharges(
  database: FinanceDatabase,
  { studentId, payerId, now }: PayerOpenChargesInput & { now: Date },
): Promise<PayerOpenCharge[]> {
  const students = await database.student.findMany({
    where: {
      id: { not: studentId },
      OR: [
        { contracts: { some: { payerId, deletedAt: null } } },
        {
          orderLinks: {
            some: { deletedAt: null, order: { payerId, deletedAt: null, cancelledAt: null } },
          },
        },
      ],
    },
    select: { id: true, fullName: true },
  });
  const rows: PayerOpenCharge[] = [];
  for (const { id, fullName } of students) {
    const ledger = await readStudentLedger(database, { studentId: id, now });
    const paidBy = await database.installment.findMany({
      where: {
        id: { in: ledger.charges.map((charge) => charge.id) },
        order: { OR: [{ payerId }, { contract: { payerId } }] },
      },
      select: { id: true },
    });
    const own = new Set(paidBy.map((row) => row.id));
    for (const charge of ledger.charges) {
      const enrollment = ledger.enrollments.find((row) => row.id === charge.enrollmentId);
      const account = accountOf(ledger, charge);
      const status = chargeStatus(account, ledger.today);
      if (!own.has(charge.id) || status === "paid" || status === "canceled") continue;
      if (owedToday(account, ledger.today) === 0) continue;
      rows.push({
        studentId: id,
        studentName: fullName,
        version: chargeVersion(charge, enrollment ?? null),
        charge,
        enrollment: enrollment ?? null,
        timeline: ledger.timelines[charge.id]!,
      });
    }
  }
  return rows.toSorted((left, right) => left.charge.due.localeCompare(right.charge.due));
}
