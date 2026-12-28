import type { Student, TransactionClient } from "@lazuli/db";
import { effectiveEnrollmentHistory } from "@lazuli/db/enrollment-history";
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

/** Staff may always mark a student as active; the screen warns when there is no class yet. */
export function studentStatusOptions(
  current: Student["status"],
  started: boolean,
): Student["status"][] {
  return studentStatusSchema.options.filter(
    (status) => status === current || status !== "INTAKE" || !started,
  );
}
