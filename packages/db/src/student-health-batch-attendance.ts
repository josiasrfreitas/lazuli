import type { AttendanceProgress } from "@lazuli/domain";
import { computeAttendanceInEnrollmentWindows } from "./attendance-percent.js";
import type { TransactionClient } from "./client.js";
import type { HealthEnrollment } from "./student-health.js";

export async function readHealthAttendanceBatch(input: {
  database: Pick<TransactionClient, "$kysely">;
  enrollments: Array<HealthEnrollment & { studentId: string }>;
  today: Date;
}): Promise<Array<AttendanceProgress & { studentId: string }>> {
  const byEnrollment = await computeAttendanceInEnrollmentWindows({
    database: input.database,
    windows: input.enrollments.map((enrollment) => ({
      enrollment,
      semester: { ...enrollment.class.semester, endDate: input.today },
    })),
  });
  return input.enrollments.map(({ id, studentId }) => ({ studentId, ...byEnrollment.get(id)! }));
}
