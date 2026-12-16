import type { KyselyDatabase, TransactionClient } from "@lazuli/db";
import { sql, type SelectQueryBuilder } from "kysely";

type MarkTables = {
  mark: KyselyDatabase["Attendance"];
  session: KyselyDatabase["ClassSession"];
  enrollment: KyselyDatabase["Enrollment"];
  pupil: KyselyDatabase["Student"];
  cohort: KyselyDatabase["Class"];
};

/** Confirmed marks in the session's own class, through an inclusive civil date. */
export function confirmedMarksThrough(
  db: TransactionClient["$kysely"],
  through: string,
): SelectQueryBuilder<KyselyDatabase & MarkTables, keyof MarkTables, object> {
  return db
    .selectFrom("Attendance as mark")
    .innerJoin("ClassSession as session", "session.id", "mark.class_session_id")
    .innerJoin("Enrollment as enrollment", (join) =>
      join
        .onRef("enrollment.id", "=", "mark.enrollment_id")
        .onRef("enrollment.class_id", "=", "session.class_id"),
    )
    .innerJoin("Student as pupil", "pupil.id", "enrollment.student_id")
    .innerJoin("Class as cohort", "cohort.id", "session.class_id")
    .where("pupil.deleted_at", "is", null)
    .where("cohort.deleted_at", "is", null)
    .where("session.deleted_at", "is", null)
    .where("mark.deleted_at", "is", null)
    .where("enrollment.deleted_at", "is", null)
    .where("session.status", "!=", "CANCELLED")
    .where("session.attendance_confirmed_at", "is not", null)
    .where("session.date", "<=", sql<Date>`${through}::date`);
}
