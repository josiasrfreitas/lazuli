import { sql } from "kysely";
import { confirmedMarksThrough } from "../attendance/confirmed-marks.js";
import { readClassLabels } from "../classes/read-labels.js";
import { saoPauloDateOnly } from "@lazuli/domain";
import { z } from "@lazuli/validators";
import type { Context } from "../trpc/context.js";
import { adminProcedure, teacherProcedure } from "../trpc/init.js";

const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
const MONTH_DAYS = 30;
const QUARTER_DAYS = 90;
const HALF_YEAR_DAYS = 180;
const ISO_DATE_LENGTH = 10;

type AttendanceWeek = {
  week: string;
  classId: string;
  className: string;
  present: number;
  marked: number;
};
type AttendanceScope = { start: string; end: string; teacherId: string | null };

function weeklyAttendance(
  db: Context["db"],
  { start, end, teacherId }: AttendanceScope,
): Promise<AttendanceWeek[]> {
  return confirmedMarksThrough(db.$kysely, end)
    .leftJoin("ClassSessionRecord as record", (join) =>
      join.onRef("record.class_session_id", "=", "session.id").on("record.deleted_at", "is", null),
    )
    .where("session.date", ">=", sql<Date>`${start}::date`)
    .$if(teacherId !== null, (query) =>
      query.where(
        sql<boolean>`coalesce(record.teaching_teacher_id,session.usual_teacher_id)=${teacherId}::uuid`,
      ),
    )
    .select([
      sql<string>`date_trunc('week',session.date)::date::text`.as("week"),
      "cohort.id as classId",
      "cohort.portal_class_name as className",
      sql<number>`count(*) filter(where mark.status='PRESENT')::int`.as("present"),
      sql<number>`count(*)::int`.as("marked"),
    ])
    .groupBy([sql`week`, "cohort.id"])
    .orderBy("week")
    .orderBy("cohort.portal_class_name")
    .execute();
}
export const schoolAttendanceTrend = adminProcedure
  .input(z.object({ year: z.number().int().min(MIN_YEAR).max(MAX_YEAR) }))
  .query(async ({ ctx, input }) => {
    const today = saoPauloDateOnly(ctx.now ?? new Date());
    const rows = await weeklyAttendance(ctx.db, {
      start: `${input.year}-01-01`,
      end: [`${input.year}-12-31`, today].toSorted()[0]!,
      teacherId: null,
    });
    const labels = await readClassLabels(ctx.db, [...new Set(rows.map((row) => row.classId))]);
    return rows.map((row) => ({
      ...row,
      className: labels.get(row.classId)!.local,
      modelLabel: labels.get(row.classId)!.model,
    }));
  });
export const teacherPeriod = z
  .object({
    days: z.union([z.literal(MONTH_DAYS), z.literal(QUARTER_DAYS), z.literal(HALF_YEAR_DAYS)]),
  })
  .strict();
export const teacherAttendanceTrend = teacherProcedure
  .input(teacherPeriod)
  .query(({ ctx, input }) => {
    const end = saoPauloDateOnly(ctx.now ?? new Date());
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - input.days + 1);
    return weeklyAttendance(ctx.db, {
      start: start.toISOString().slice(0, ISO_DATE_LENGTH),
      end,
      teacherId: ctx.staffUser.id,
    });
  });
