// Runs in plain Node as well, from infra/deploy: types aside, it imports nothing that needs a build.
import { planRegistrations } from "@lazuli/domain/registration-links";
import type { RegistrationFacts, RegistrationPlan } from "@lazuli/domain/registration-links";

type Value = string | string[] | boolean | null;
/** Runs one statement with $1, $2… in the caller's transaction. */
export type Query = <Row>(sql: string, values: Value[]) => Promise<Row[]>;
export type StudentPlan = RegistrationPlan & {
  studentId: string;
  /** Open risks still kept on a proposal, which go to the registration once there is one. */
  risks: number;
};

const TODAY = "(now() AT TIME ZONE 'America/Sao_Paulo')::date";

/**
 * The registrations a proposal speaks of: the latest one of its class, or every current one of the
 * student while the class has none. More than one means it is not certain.
 */
export const placementRegistrations = (placement: string): string => `coalesce((
    SELECT ARRAY[reg.id] FROM registration_enrollments link
    JOIN registrations reg ON reg.id = link.registration_id AND reg.deleted_at IS NULL
    LEFT JOIN "Contract" agreed ON agreed.registration_id = reg.id AND agreed.deleted_at IS NULL
    WHERE link.enrollment_id = coalesce(${placement}.source_enrollment_id, ${placement}.enrollment_id)
    ORDER BY coalesce(agreed.starts_on, reg.starts_on) DESC NULLS LAST, reg.id LIMIT 1
  ), (
    SELECT array_agg(reg.id) FROM registrations reg
    LEFT JOIN "Contract" agreed ON agreed.registration_id = reg.id AND agreed.deleted_at IS NULL
    WHERE reg.student_id = ${placement}.student_id AND reg.deleted_at IS NULL
      AND coalesce((agreed.terminated_at AT TIME ZONE 'America/Sao_Paulo')::date, agreed.ends_on,
        reg.ended_on, reg.ends_on, 'infinity') >= ${TODAY}
  ))`;

/** The risk lives on the registration; the proposal keeps it only while there is none for certain. */
export const placementRisk = (placement: string): string => `(${placement}.exit_risk_active
  OR EXISTS (SELECT 1 FROM registrations risky
    WHERE risky.risk AND risky.id = ANY(${placementRegistrations(placement)})))`;

const OPEN_PLACEMENT = `placement.deleted_at IS NULL AND EXISTS (SELECT 1 FROM "Semester" period
  WHERE period.id = placement.semester_id AND period.deleted_at IS NULL
    AND period.end_date >= ${TODAY})`;

// The same rows, dates and exclusions as the page's own reading (student-ledger-query.ts).
const FACTS = `
SELECT student.id AS "studentId", json_build_object(
  'contracts', (SELECT coalesce(json_agg(json_build_object(
    'id', contract.id,
    'registrationId', live.id,
    'lost', contract.registration_id IS NOT NULL AND live.id IS NULL,
    'renewedFromId', contract.renewed_from_id,
    'start', contract.starts_on,
    'end', coalesce((contract.terminated_at AT TIME ZONE 'America/Sao_Paulo')::date, contract.ends_on)
  ) ORDER BY contract.id), '[]') FROM "Contract" contract
    LEFT JOIN registrations live ON live.id = contract.registration_id AND live.deleted_at IS NULL
    WHERE contract.student_id = student.id AND contract.deleted_at IS NULL),
  'stays', (SELECT coalesce(json_agg(json_build_object(
    'id', stay.id,
    'from', stay.entry_date,
    'to', coalesce(stay.exit_date, greatest(period.end_date, stay.entry_date)),
    'exit', stay.exit_date
  ) ORDER BY stay.entry_date, stay.id), '[]') FROM "Enrollment" stay
    JOIN "Class" class ON class.id = stay.class_id AND class.deleted_at IS NULL
    JOIN "Semester" period ON period.id = class.semester_id
    WHERE stay.student_id = student.id AND stay.deleted_at IS NULL),
  'registrations', (SELECT coalesce(json_agg(json_build_object(
    'id', reg.id,
    'startsOn', reg.starts_on,
    'endsOn', reg.ends_on,
    'endedOn', reg.ended_on,
    'renewedFromId', reg.renewed_from_id,
    'automatic', reg.backfill_reason IS NOT NULL,
    'withContract', EXISTS (SELECT 1 FROM "Contract" WHERE registration_id = reg.id),
    'edited', reg.created_by_id IS NOT NULL OR reg.updated_by_id IS NOT NULL,
    'inUse', reg.created_by_id IS NOT NULL OR reg.updated_by_id IS NOT NULL
      OR EXISTS (SELECT 1 FROM "Order" WHERE registration_id = reg.id)
      -- Undoing a change of the student's page needs the same id that its history has.
      OR EXISTS (SELECT 1 FROM student_ledger_changes change WHERE change.student_id = reg.student_id
        AND (strpos(change.enrollments::text, reg.id::text) > 0
          OR strpos(change.charges::text, reg.id::text) > 0))
      OR EXISTS (SELECT 1 FROM registrations renewal WHERE renewal.renewed_from_id = reg.id)
      -- A risk that a proposal shows goes back to it, so the registration can still leave.
      OR (reg.risk AND NOT EXISTS (SELECT 1 FROM "SemesterPlacement" placement
        WHERE placement.student_id = reg.student_id AND ${OPEN_PLACEMENT}
          AND ${placementRegistrations("placement")} = ARRAY[reg.id]))
  ) ORDER BY reg.id), '[]') FROM registrations reg
    WHERE reg.student_id = student.id AND reg.deleted_at IS NULL),
  'links', (SELECT coalesce(json_agg(json_build_object(
    'registrationId', link.registration_id,
    'enrollmentId', link.enrollment_id,
    'reason', link.backfill_reason
  ) ORDER BY link.registration_id, link.enrollment_id), '[]') FROM registration_enrollments link
    JOIN registrations reg ON reg.id = link.registration_id
    WHERE reg.student_id = student.id AND reg.deleted_at IS NULL),
  'taken', (SELECT coalesce(json_agg(id), '[]') FROM registrations
    WHERE student_id = student.id AND deleted_at IS NOT NULL)
) AS facts, (SELECT count(*)::int FROM "SemesterPlacement" placement
  WHERE placement.student_id = student.id AND placement.exit_risk_active AND ${OPEN_PLACEMENT}
) AS risks
FROM "Student" student WHERE student.id = ANY($1::uuid[]) AND student.deleted_at IS NULL
ORDER BY student.id`;

/** Without any lock: what would be done now. */
export async function planStudents(query: Query, studentIds: string[]): Promise<StudentPlan[]> {
  const rows = await query<{ studentId: string; facts: RegistrationFacts; risks: number }>(FACTS, [
    studentIds,
  ]);
  return rows.map(({ studentId, facts, risks }) => ({
    ...planRegistrations(facts),
    studentId,
    risks,
  }));
}

/** The same lock as every entry into a class and every contract; the order prevents deadlocks. */
export async function lockStudents(query: Query, studentIds: string[]): Promise<void> {
  await query(
    `SELECT bool_and(pg_advisory_xact_lock(hashtextextended('enrollment:' || student.id, 0)) IS NULL)
       AS locked
     FROM (SELECT DISTINCT unnest($1::uuid[])::text AS id ORDER BY id) student`,
    [studentIds],
  );
}

/**
 * Leaves the registrations of these students as their contracts and classes say. Each caller writes
 * first and calls this last, so of two people at once the second one reads what both did.
 */
export async function syncRegistrations(
  query: Query,
  { studentIds, runId = null }: { studentIds: string[]; runId?: string | null },
): Promise<StudentPlan[]> {
  if (studentIds.length === 0) return [];
  await lockStudents(query, studentIds);
  // A charge being added to one of them is seen below, or waits.
  await query(
    "SELECT id FROM registrations WHERE student_id = ANY($1::uuid[]) ORDER BY id FOR UPDATE",
    [studentIds],
  );
  const plans = await planStudents(query, studentIds);
  for (const plan of plans) await applyPlan(query, { plan, runId });
  return plans;
}

type Write = { plan: StudentPlan; runId: string | null };

// Nothing here moves updated_at, so a later change by anybody else can be told apart.
async function applyPlan(query: Query, { plan, runId }: Write): Promise<void> {
  if (plan.drop.length > 0) await returnRisks(query, plan);
  if (plan.unlink.length > 0)
    await query(
      `DELETE FROM registration_enrollments link USING json_to_recordset($1::json)
         AS gone("registrationId" uuid, "enrollmentId" uuid)
       WHERE link.registration_id = gone."registrationId"
         AND link.enrollment_id = gone."enrollmentId" AND link.backfill_reason IS NOT NULL`,
      [JSON.stringify(plan.unlink)],
    );
  if (plan.drop.length > 0)
    await query("DELETE FROM registrations WHERE id = ANY($1::uuid[])", [plan.drop]);
  await writeRegistrations(query, { plan, runId });
  if (plan.link.length > 0)
    await query(
      `INSERT INTO registration_enrollments
         (registration_id, enrollment_id, backfill_run_id, backfill_reason)
       SELECT "registrationId", "enrollmentId", $1::uuid, reason FROM json_to_recordset($2::json)
         AS made("registrationId" uuid, "enrollmentId" uuid, reason text)`,
      [runId, JSON.stringify(plan.link)],
    );
  if (plan.risks > 0 || plan.drop.length > 0) await moveRisks(query, plan.studentId);
}

async function writeRegistrations(query: Query, { plan, runId }: Write): Promise<void> {
  if (plan.create.length > 0)
    await query(
      `INSERT INTO registrations (id, created_at, updated_at, student_id, starts_on, ends_on,
         ended_on, renewed_from_id, backfill_run_id, backfill_reason)
       SELECT id, now(), now(), $1::uuid, "startsOn", "endsOn", "endedOn", "renewedFromId",
         $2::uuid, reason
       FROM json_to_recordset($3::json) AS made(id uuid, "startsOn" date, "endsOn" date,
         "endedOn" date, "renewedFromId" uuid, reason text)`,
      [plan.studentId, runId, JSON.stringify(plan.create)],
    );
  if (plan.update.length > 0)
    await query(
      `UPDATE registrations SET starts_on = made."startsOn", ends_on = made."endsOn",
         ended_on = made."endedOn", renewed_from_id = made."renewedFromId"
       FROM json_to_recordset($1::json) AS made(id uuid, "startsOn" date, "endsOn" date,
         "endedOn" date, "renewedFromId" uuid) WHERE registrations.id = made.id`,
      [JSON.stringify(plan.update)],
    );
  // The contract says the period from now on.
  if (plan.attach.length > 0)
    await query(
      `UPDATE registrations SET starts_on = NULL, ends_on = NULL, ended_on = NULL
       WHERE id = ANY($1::uuid[])`,
      [plan.attach.map((row) => row.registrationId)],
    );
  const contracts = [
    ...plan.attach,
    ...plan.create.flatMap(({ id, contractId }) =>
      contractId ? [{ contractId, registrationId: id }] : [],
    ),
  ];
  if (contracts.length > 0)
    await query(
      `UPDATE "Contract" SET registration_id = made."registrationId"
       FROM json_to_recordset($1::json) AS made("contractId" uuid, "registrationId" uuid)
       WHERE "Contract".id = made."contractId" AND "Contract".registration_id IS NULL`,
      [JSON.stringify(contracts)],
    );
}

/** Before a registration leaves, its open risk goes back to the proposals that showed it. */
async function returnRisks(query: Query, { studentId, drop }: StudentPlan): Promise<void> {
  await query(
    `UPDATE "SemesterPlacement" placement SET exit_risk_active = true FROM registrations gone
     WHERE gone.id = ANY($2::uuid[]) AND gone.risk AND placement.student_id = $1::uuid
       AND ${OPEN_PLACEMENT} AND ${placementRegistrations("placement")} = ARRAY[gone.id]`,
    [studentId, drop],
  );
}

async function moveRisks(query: Query, studentId: string): Promise<void> {
  await query(
    `WITH moved AS (
       SELECT placement.id, (${placementRegistrations("placement")})[1] AS registration_id
       FROM "SemesterPlacement" placement
       WHERE placement.student_id = $1::uuid AND placement.exit_risk_active AND ${OPEN_PLACEMENT}
         AND cardinality(${placementRegistrations("placement")}) = 1
     ), raised AS (
       UPDATE registrations SET risk = true WHERE id IN (SELECT registration_id FROM moved)
     )
     UPDATE "SemesterPlacement" SET exit_risk_active = false WHERE id IN (SELECT id FROM moved)`,
    [studentId],
  );
}
