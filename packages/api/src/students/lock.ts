import type { TransactionClient } from "@lazuli/db";
import { lockStudentEnrollment } from "../enrollment/data.js";

type LockDatabase = Pick<TransactionClient, "$queryRaw">;

/**
 * Whoever deletes a student or creates, ends or reopens a contract holds these, in this order:
 * enrollment lock, student row, contract rows. Another order would let two of them deadlock.
 */
export async function lockStudent(database: LockDatabase, id: string): Promise<void> {
  await lockStudentEnrollment(database, id);
  await database.$queryRaw`SELECT id FROM "Student" WHERE id = ${id}::uuid FOR UPDATE`;
}

export async function lockStudentContracts(database: LockDatabase, id: string): Promise<void> {
  await lockStudent(database, id);
  await database.$queryRaw`
    SELECT id FROM "Contract" WHERE student_id = ${id}::uuid ORDER BY id FOR UPDATE
  `;
}
