import { contractAt, effectiveEnrollmentHistory, type TransactionClient } from "@lazuli/db";

type Entry = {
  id: string;
  enrollmentId: string;
  effectiveDate: Date;
  kind: string;
  sourceEnrollmentId: string | null;
};

/** Recheck after the enrollment lock so a concurrent publication or termination cannot race the worker. */
export async function canApplyEntry(database: TransactionClient, input: Entry): Promise<boolean> {
  const { studentId } = await database.enrollment.findUniqueOrThrow({
    where: { id: input.enrollmentId },
    select: { studentId: true },
  });
  await lockStudent(database, studentId);
  if (!(await studentMayEnter(database, { input, studentId }))) return false;
  if (await enteredByFormation(database, input.id)) return true;
  const contract = await database.contract.findFirst({
    where: { studentId, ...contractAt(input.effectiveDate) },
    select: { id: true },
  });
  return contract !== null;
}

async function studentMayEnter(
  database: TransactionClient,
  { input, studentId }: { input: Entry; studentId: string },
): Promise<boolean> {
  if (input.kind !== "ENTRY" || input.sourceEnrollmentId) return true;
  const student = await database.student.findFirst({
    where: {
      id: studentId,
      OR: [
        { status: { notIn: ["DROPPED", "SUSPENDED", "COMPLETED"] } },
        { enrollments: { some: effectiveEnrollmentHistory(input.effectiveDate) } },
      ],
    },
    select: { id: true },
  });
  return student !== null;
}

/** The team decided this entry. A contract missing by now stays as a warning on the board. */
async function enteredByFormation(
  database: TransactionClient,
  entryActionId: string,
): Promise<boolean> {
  const published = await database.semesterPlacement.count({
    where: { entryActionId, publishedAt: { not: null }, deletedAt: null },
  });
  return published > 0;
}

async function lockStudent(database: TransactionClient, studentId: string): Promise<void> {
  await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"enrollment:" + studentId.toLowerCase()}, 0))`;
}
