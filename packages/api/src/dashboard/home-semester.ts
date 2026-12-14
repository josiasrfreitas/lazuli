import type { KyselyDatabase, TransactionClient } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";
import { sql, type SelectQueryBuilder } from "kysely";
import { dateOnly, linkItem, type HomeItem } from "./home-model.js";

type Page = { now: Date; skip: number; take: number };
type PlacementDatabase = KyselyDatabase & {
  placement: KyselyDatabase["SemesterPlacement"];
  student: KyselyDatabase["Student"];
  semester: KyselyDatabase["Semester"];
};
type OpenPlacementQuery = SelectQueryBuilder<
  PlacementDatabase,
  "placement" | "student" | "semester",
  Record<never, never>
>;
const PLACEMENT_ID = "placement.id" as const;

/** Unpublished placements for a Period that has not ended; `withPlan` splits the two queues. */
function openPlacements(
  database: TransactionClient,
  { now, withPlan }: { now: Date; withPlan: boolean },
): OpenPlacementQuery {
  return database.$kysely
    .selectFrom("SemesterPlacement as placement")
    .innerJoin("Student as student", "student.id", "placement.student_id")
    .innerJoin("Semester as semester", "semester.id", "placement.semester_id")
    .where("placement.deleted_at", "is", null)
    .where("placement.declined_at", "is", null)
    .where("placement.published_at", "is", null)
    .where("placement.plan_id", withPlan ? "is not" : "is", null)
    .where("student.deleted_at", "is", null)
    .where("student.status", "in", ["ACTIVE", "INTAKE"])
    .where("semester.deleted_at", "is", null)
    .where("semester.end_date", ">=", new Date(saoPauloDateOnly(now)));
}

/** Match publication's effective entry date, sorting before taking a preview or page. */
export async function readSemesterPending(
  database: TransactionClient,
  { now, skip, take }: Page,
): Promise<{ total: number; items: HomeItem[] }> {
  const entryDate = sql<Date>`coalesce(placement.effective_date, semester.start_date)`;
  const base = openPlacements(database, { now, withPlan: true });
  const [count, rows] = await Promise.all([
    base.select(sql<number>`count(*)::int`.as("total")).executeTakeFirstOrThrow(),
    base
      .select([
        PLACEMENT_ID,
        "placement.student_id as studentId",
        "placement.stage_id as stageId",
        "placement.semester_id as semesterId",
        "placement.plan_id as planId",
        "student.full_name as studentName",
        "semester.name as semesterName",
        entryDate.as("entryDate"),
      ])
      .orderBy(entryDate)
      .orderBy("placement.created_at")
      .orderBy(PLACEMENT_ID)
      .offset(skip)
      .limit(take)
      .execute(),
  ]);
  return {
    total: count.total,
    items: rows.map((row) =>
      linkItem({
        pending: { studentId: row.studentId, stageId: row.stageId },
        id: row.id,
        title: row.studentName,
        detail: `Revisar proposta · ${row.semesterName}`,
        href: `/organizacao?semestre=${row.semesterId}${row.planId ? `&turma=${row.planId}` : "&visao=review"}`,
        date: dateOnly(row.entryDate),
        timing: { kind: "entry", date: dateOnly(row.entryDate) },
      }),
    ),
  };
}

/**
 * Placements for the next Period with no Class Plan chosen yet, oldest first so the first
 * preview item carries the longest wait. `date` is the business date the placement was recorded.
 */
export async function readNextClassPending(
  database: TransactionClient,
  { now, skip, take }: Page,
): Promise<{ total: number; items: HomeItem[] }> {
  const base = openPlacements(database, { now, withPlan: false });
  const [count, rows] = await Promise.all([
    base.select(sql<number>`count(*)::int`.as("total")).executeTakeFirstOrThrow(),
    base
      .leftJoin("Stage as stage", "stage.id", "placement.stage_id")
      .select([
        PLACEMENT_ID,
        "placement.student_id as studentId",
        "placement.stage_id as stageId",
        "placement.semester_id as semesterId",
        "placement.created_at as createdAt",
        "student.full_name as studentName",
        "semester.name as semesterName",
        "stage.name as stageName",
      ])
      .orderBy("placement.created_at")
      .orderBy(PLACEMENT_ID)
      .offset(skip)
      .limit(take)
      .execute(),
  ]);
  return {
    total: count.total,
    items: rows.map((row) => {
      const recorded = saoPauloDateOnly(row.createdAt);
      return {
        ...linkItem({
          pending: { studentId: row.studentId, stageId: row.stageId },
          id: row.id,
          title: row.studentName,
          detail: row.stageName ? `${row.semesterName} · ${row.stageName}` : row.semesterName,
          href: `/organizacao?semestre=${row.semesterId}&visao=review`,
          date: recorded,
          timing: { kind: "waiting", since: row.createdAt.toISOString() },
        }),
        ...(row.stageName ? { stageName: row.stageName } : {}),
      };
    }),
  };
}
