import type { TransactionClient } from "@lazuli/db";
import { Prisma } from "@lazuli/db/prisma";
import { saoPauloDateOnly } from "@lazuli/domain";

export type ForecastCounts = {
  /** Distinct students of the plan who come from the current semester. */
  base: number;
  staying: number;
  leaving: number;
  undecided: number;
  /** Students entering without an origin: outside the base. */
  entrants: number;
};
export type ContinuityForecast = {
  /** The latest semester already started. */
  current: { id: string; period: string } | null;
  /** The next semester that has a plan, or else the next one registered. */
  next: { id: string; period: string; start: string } | null;
  /** Null while the next semester has no plan. */
  counts: ForecastCounts | null;
};
type Row = ForecastCounts & {
  currentId: string | null;
  currentPeriod: string | null;
  nextId: string | null;
  nextPeriod: string | null;
  nextStart: string | null;
};

/** `current` started last; `next` has not started, and one with a plan comes before the others. */
export function planSemesters(today: string): Prisma.Sql {
  return Prisma.sql`current AS (
    SELECT id,name,start_date FROM "Semester" WHERE deleted_at IS NULL AND start_date<=${today}::date
    ORDER BY start_date DESC,id LIMIT 1
  ), next AS (
    SELECT s.id,s.name,s.start_date,EXISTS (
      SELECT FROM "SemesterPlacement" p JOIN "Student" st ON st.id=p.student_id AND st.deleted_at IS NULL
      WHERE p.semester_id=s.id AND p.deleted_at IS NULL
    ) AS planned
    FROM "Semester" s WHERE s.deleted_at IS NULL AND s.start_date>${today}::date
    ORDER BY planned DESC,s.start_date,s.id LIMIT 1
  )`;
}

/**
 * Who continues into the next semester, by the plan as it stands now. This is the only place that
 * reads an answer out of `SemesterPlacement`; nothing is stored, so every read is live.
 *
 * - A "stays" answer is saved as UNDECIDED with a reason, and CHANGE is "stays, in another class".
 * - LEAVING also carries a reason, but it is a risk under follow-up, not an answer: undecided.
 * - Publishing clears the reason, so a published place counts as staying by itself.
 * - A student whose places disagree is undecided.
 */
export async function continuityForecast(
  db: TransactionClient,
  now: Date,
): Promise<ContinuityForecast> {
  const today = saoPauloDateOnly(now);
  const [row] = await db.$queryRaw<[Row]>`
    WITH places AS (
      SELECT p.semester_id,p.student_id,p.mode,p.source_progress_id IS NOT NULL AS sourced,
        p.declined_at IS NOT NULL AS leaving,
        p.declined_at IS NULL AND (p.published_at IS NOT NULL
          OR (p.continuity<>'LEAVING' AND btrim(coalesce(p.continuity_reason,''))<>'')) AS staying
      FROM "SemesterPlacement" p
      JOIN "Student" st ON st.id=p.student_id AND st.deleted_at IS NULL
      WHERE p.deleted_at IS NULL
    ), ${planSemesters(today)}, students AS (
      SELECT places.student_id,bool_or(sourced) AS sourced,
        bool_and(leaving) FILTER (WHERE sourced) AS leaving,
        bool_and(staying) FILTER (WHERE sourced) AS staying,
        bool_or(mode='ENTRY' AND NOT leaving) AS entering
      FROM places JOIN next ON next.id=places.semester_id GROUP BY places.student_id
    ), counts AS (
      SELECT count(*) FILTER (WHERE sourced)::int AS base,
        count(*) FILTER (WHERE sourced AND staying)::int AS staying,
        count(*) FILTER (WHERE sourced AND leaving)::int AS leaving,
        count(*) FILTER (WHERE sourced AND NOT staying AND NOT leaving)::int AS undecided,
        count(*) FILTER (WHERE NOT sourced AND entering)::int AS entrants
      FROM students
    )
    SELECT counts.*,current.id AS "currentId",current.name AS "currentPeriod",
      next.id AS "nextId",next.name AS "nextPeriod",next.start_date::text AS "nextStart"
    FROM counts LEFT JOIN current ON true LEFT JOIN next ON true`;
  const { currentId, currentPeriod, nextId, nextPeriod, nextStart, ...counts } = row;
  return {
    current: currentId && currentPeriod ? { id: currentId, period: currentPeriod } : null,
    next:
      nextId && nextPeriod && nextStart
        ? { id: nextId, period: nextPeriod, start: nextStart }
        : null,
    counts: counts.base + counts.entrants > 0 ? counts : null,
  };
}
