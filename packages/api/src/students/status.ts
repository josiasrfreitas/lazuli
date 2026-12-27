import { settleRegistrations } from "@lazuli/db/registrations";
import type { studentSetStatusInputSchema, z } from "@lazuli/validators";
import { saoPauloDateOnly } from "@lazuli/domain";

import { lockStudentEnrollment, type EnrollmentDatabase } from "../enrollment/data.js";
import type { PlacementReviewDatabase } from "@lazuli/db/semester-placement-review";
import { hasEffectiveEnrollment, studentStatusOptions } from "./status-options.js";
import { cancelScheduledEntries } from "../enrollment/cancel-scheduled-entries.js";
import { badRequest, notFound } from "../trpc/errors.js";
import { STUDENT_NOT_FOUND_MESSAGE } from "./errors.js";
import type { StudentDatabase } from "./related-records.js";

type StudentSetStatusInput = z.infer<typeof studentSetStatusInputSchema>;
type LifecycleClosingStatus = Extract<
  StudentSetStatusInput["status"],
  "DROPPED" | "SUSPENDED" | "COMPLETED"
>;

export async function setStudentStatus(input: {
  database: EnrollmentDatabase & PlacementReviewDatabase & StudentDatabase;
  now: Date;
  staffUserId: string;
  values: StudentSetStatusInput;
}): Promise<{ id: string }> {
  await lockStudentEnrollment(input.database, input.values.id);
  const student = await input.database.student.findUnique({
    where: { id: input.values.id, deletedAt: null },
    select: { id: true, status: true },
  });
  if (!student) throw notFound(STUDENT_NOT_FOUND_MESSAGE);
  const effectiveDate = saoPauloDateOnly(input.now);
  const started = await hasEffectiveEnrollment(input.database, {
    studentId: student.id,
    today: new Date(effectiveDate),
  });
  if (!studentStatusOptions(student.status, started).includes(input.values.status)) {
    throw badRequest(
      "O aluno já teve matrícula efetivada e não pode voltar ao processo de entrada.",
    );
  }
  if (leavesScheduledEntries(input.values.status, started)) {
    await cancelScheduledEntries(input.database, {
      entries: { enrollment: { studentId: student.id } },
      reason: "Situação acadêmica encerrada antes da entrada em turma.",
      now: input.now,
      staffUserId: input.staffUserId,
    });
  }

  await input.database.student.update({
    where: { id: input.values.id },
    data: { status: input.values.status },
    select: { id: true },
  });
  if (isLifecycleClosingStatus(input.values.status)) {
    await closeActiveAcademicLifecycleRows({
      database: input.database,
      effectiveDate,
      reason: input.values.status,
      studentId: input.values.id,
    });
  }

  return { id: input.values.id };
}

async function closeActiveAcademicLifecycleRows(input: {
  database: StudentDatabase;
  effectiveDate: string;
  reason: LifecycleClosingStatus;
  studentId: string;
}): Promise<void> {
  if (!(await tableExists(input.database, "Enrollment"))) {
    return;
  }

  const closedEnrollments = await input.database.$queryRaw<Array<{ id: string }>>`
    UPDATE "Enrollment"
    SET "exit_date" = ${input.effectiveDate}::date,
        "exit_reason" = ${input.reason}::"EnrollmentExitReason"
    WHERE "student_id" = ${input.studentId}::uuid
      AND "deleted_at" IS NULL
      AND "exit_date" IS NULL
      AND "entry_date" <= ${input.effectiveDate}::date
    RETURNING "id"::text AS "id"
  `;

  if (
    closedEnrollments.length === 0 ||
    !(await tableExists(input.database, "PedagogicalProgress"))
  ) {
    return;
  }

  await settleRegistrations(input.database, [input.studentId]);
  const enrollmentIds = closedEnrollments.map((enrollment) => enrollment.id);
  await input.database.$executeRaw`
    UPDATE "PedagogicalProgress"
    SET "end_date" = ${input.effectiveDate}::date,
        "end_reason" = ${input.reason}::"ProgressEndReason"
    WHERE "enrollment_id"::text = ANY(${enrollmentIds}::text[])
      AND "deleted_at" IS NULL
      AND "start_date" <= ${input.effectiveDate}::date
      AND "end_date" IS NULL
  `;
}

async function tableExists(database: StudentDatabase, tableName: string): Promise<boolean> {
  const rows = await database.$queryRaw<Array<{ exists: boolean }>>`
    SELECT to_regclass(${`"${tableName}"`}) IS NOT NULL AS "exists"
  `;

  return rows[0]?.exists ?? false;
}

/** An entry that survives brings the student back, so leaving for good cancels every one of them. */
function leavesScheduledEntries(
  status: StudentSetStatusInput["status"],
  started: boolean,
): boolean {
  return status === "DROPPED" || status === "COMPLETED" || (status === "SUSPENDED" && !started);
}

function isLifecycleClosingStatus(
  status: StudentSetStatusInput["status"],
): status is LifecycleClosingStatus {
  return status === "DROPPED" || status === "SUSPENDED" || status === "COMPLETED";
}
