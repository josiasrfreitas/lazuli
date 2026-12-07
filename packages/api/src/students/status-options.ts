import { effectiveEnrollmentHistory, type Student, type TransactionClient } from "@lazuli/db";
import { studentStatusSchema } from "@lazuli/validators";

export async function hasEffectiveEnrollment(
  database: Pick<TransactionClient, "enrollment">,
  { studentId, today }: { studentId: string; today: Date },
): Promise<boolean> {
  return Boolean(
    await database.enrollment.findFirst({
      where: { studentId, ...effectiveEnrollmentHistory(today) },
      select: { id: true },
    }),
  );
}

export function studentStatusOptions(
  current: Student["status"],
  started: boolean,
): Student["status"][] {
  const unavailable = started ? "INTAKE" : "ACTIVE";
  return studentStatusSchema.options.filter(
    (status) => status === current || status !== unavailable,
  );
}
