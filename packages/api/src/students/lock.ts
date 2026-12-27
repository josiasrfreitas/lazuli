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

/**
 * For a debt written straight on a student, without a contract row to hold. Taken before the
 * student is read: a deletion in progress finishes first, and a later one sees the debt.
 */
export async function lockStudents(database: LockDatabase, ids: string[]): Promise<void> {
  for (const id of [...new Set(ids)].toSorted()) await lockStudent(database, id);
}

export async function lockStudentContracts(database: LockDatabase, id: string): Promise<void> {
  await lockStudent(database, id);
  await database.$queryRaw`
    SELECT id FROM "Contract" WHERE student_id = ${id}::uuid ORDER BY id FOR UPDATE
  `;
}
