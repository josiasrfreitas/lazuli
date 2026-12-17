import { contractAt, effectiveEnrollmentHistory, type TransactionClient } from "@lazuli/db";

/** Recheck after the enrollment lock so a concurrent publication or termination cannot race the worker. */
export async function canApplyEntry(
  database: TransactionClient,
  input: {
    enrollmentId: string;
    effectiveDate: Date;
    kind: string;
    sourceEnrollmentId: string | null;
  },
): Promise<boolean> {
  const { studentId } = await database.enrollment.findUniqueOrThrow({
    where: { id: input.enrollmentId },
    select: { studentId: true },
  });
  await lockStudent(database, studentId);
  return Boolean(
    await database.contract.findFirst({
      where: {
        studentId,
        ...contractAt(input.effectiveDate),
        ...(input.kind === "ENTRY" && !input.sourceEnrollmentId
          ? {
              student: {
                OR: [
                  { status: { notIn: ["DROPPED", "SUSPENDED", "COMPLETED"] } },
                  { enrollments: { some: effectiveEnrollmentHistory(input.effectiveDate) } },
                ],
              },
            }
          : {}),
      },
      select: { id: true },
    }),
  );
}

async function lockStudent(database: TransactionClient, studentId: string): Promise<void> {
  await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"enrollment:" + studentId.toLowerCase()}, 0))`;
}
