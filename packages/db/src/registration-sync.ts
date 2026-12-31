// Runs in plain Node as well, from infra/deploy: types aside, it imports nothing that needs a build.
import { planRegistrations } from "@lazuli/domain/registration-links";
import type { RegistrationFacts, RegistrationPlan } from "@lazuli/domain/registration-links";
import { semestersWithComing } from "@lazuli/domain/registration-semesters";
import type { RegistrationSpan, SemesterDates } from "@lazuli/domain/registration-semesters";

type Value = string | string[] | boolean | null;
/** Runs one statement with $1, $2… in the caller's transaction. */
export type Query = <Row>(sql: string, values: Value[]) => Promise<Row[]>;
export type StudentPlan = RegistrationPlan & { studentId: string };

const TODAY = "(now() AT TIME ZONE 'America/Sao_Paulo')::date";
const TERMINATED = "(agreed.terminated_at AT TIME ZONE 'America/Sao_Paulo')::date";
/** The contract says the period, and the day of a termination or an exit is already out. */
const FIRST_DAY = "coalesce(agreed.starts_on, reg.starts_on)";
const LAST_DAY = `coalesce(least(agreed.ends_on, ${TERMINATED} - 1),
  least(reg.ends_on, reg.ended_on - 1))`;

/**
 * The registrations a proposal speaks of: the latest one of its class, or every current one of the
 * student while the class has none. More than one means it is not certain.
 */
export const placementRegistrations = (placement: string): string => `coalesce((
    SELECT ARRAY[reg.id] FROM registration_enrollments link
    JOIN registrations reg ON reg.id = link.registration_id AND reg.deleted_at IS NULL
    LEFT JOIN "Contract" agreed ON agreed.registration_id = reg.id AND agreed.deleted_at IS NULL
    WHERE link.enrollment_id = coalesce(${placement}.source_enrollment_id, ${placement}.enrollment_id)
    ORDER BY ${FIRST_DAY} DESC NULLS LAST, reg.id LIMIT 1
  ), (
    SELECT array_agg(reg.id) FROM registrations reg
    LEFT JOIN "Contract" agreed ON agreed.registration_id = reg.id AND agreed.deleted_at IS NULL
    WHERE reg.student_id = ${placement}.student_id AND reg.deleted_at IS NULL
      AND coalesce(${LAST_DAY}, 'infinity') >= ${TODAY}
  ))`;

const openSemester = (placement: string): string => `EXISTS (SELECT 1 FROM "Semester" period
  WHERE period.id = ${placement}.semester_id AND period.deleted_at IS NULL
    AND period.end_date >= ${TODAY})`;
const OPEN_PLACEMENT = `placement.deleted_at IS NULL AND ${openSemester("placement")}`;

/**
 * The registrations whose open risk this proposal shows: those it speaks of and, until the semester
 * ends, any other of the student that no proposal of the same semester speaks of, such as of a
 * class that was dissolved. So a risk only leaves the formation when someone resolves it.
 */
export const placementRisks = (shown: string): string => `ARRAY(SELECT risky.id
  FROM registrations risky
  WHERE risky.student_id = ${shown}.student_id AND risky.risk AND risky.deleted_at IS NULL
    AND (risky.id = ANY(${placementRegistrations(shown)})
      OR (${openSemester(shown)} AND NOT EXISTS (SELECT 1 FROM "SemesterPlacement" sibling
        WHERE sibling.semester_id = ${shown}.semester_id AND sibling.deleted_at IS NULL
          AND sibling.student_id = risky.student_id
          AND risky.id = ANY(${placementRegistrations("sibling")})))))`;

/** With its period, so whoever resolves one knows which. */
export const placementRiskList = (shown: string): string => `(
  SELECT coalesce(json_agg(json_build_object(
    'id', reg.id, 'start', ${FIRST_DAY}, 'end', ${LAST_DAY}
  ) ORDER BY ${FIRST_DAY}, reg.id), '[]') FROM registrations reg
  LEFT JOIN "Contract" agreed ON agreed.registration_id = reg.id AND agreed.deleted_at IS NULL
  WHERE reg.id = ANY(${placementRisks(shown)}))`;

export const PERIODS_OF = `SELECT reg.id, ${FIRST_DAY}::text AS start, (${LAST_DAY})::text AS end
  FROM registrations reg
  LEFT JOIN "Contract" agreed ON agreed.registration_id = reg.id AND agreed.deleted_at IS NULL
  WHERE reg.id = ANY($1::uuid[]) AND reg.deleted_at IS NULL`;

/** The risk lives on the registration; the proposal keeps it only while there is none for certain. */
export const placementRisk = (shown: string): string =>
  `(${shown}.exit_risk_active OR cardinality(${placementRisks(shown)}) > 0)`;

/** Everything the linking is worked out from, for a statement that has "Student" as student. */
export const REGISTRATION_FACTS = `json_build_object(
  'today', ${TODAY},
  'contracts', (SELECT coalesce(json_agg(json_build_object(
    'id', agreed.id,
    'registrationId', live.id,
    'lost', agreed.registration_id IS NOT NULL AND live.id IS NULL,
    'renewedFromId', agreed.renewed_from_id,
    'startsOn', agreed.starts_on,
    'endsOn', agreed.ends_on,
    'endedOn', ${TERMINATED}
  ) ORDER BY agreed.id), '[]') FROM "Contract" agreed
    LEFT JOIN registrations live ON live.id = agreed.registration_id AND live.deleted_at IS NULL
    WHERE agreed.student_id = student.id AND agreed.deleted_at IS NULL),
  'stays', (SELECT coalesce(json_agg(json_build_object(
    'id', stay.id,
    'from', stay.entry_date,
    'exit', stay.exit_date,
    'periodEnd', greatest(period.end_date, stay.entry_date)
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
    'risk', reg.risk,
    'edited', reg.created_by_id IS NOT NULL OR reg.updated_by_id IS NOT NULL,
    'inUse', reg.created_by_id IS NOT NULL OR reg.updated_by_id IS NOT NULL
      OR EXISTS (SELECT 1 FROM "Order" WHERE registration_id = reg.id)
      -- Undoing a change of the student's page needs the same id that its history has.
      OR EXISTS (SELECT 1 FROM student_ledger_changes change WHERE change.student_id = reg.student_id
        AND (strpos(change.enrollments::text, reg.id::text) > 0
          OR strpos(change.charges::text, reg.id::text) > 0))
      OR EXISTS (SELECT 1 FROM registrations renewal WHERE renewal.renewed_from_id = reg.id)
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
    WHERE student_id = student.id AND deleted_at IS NOT NULL),
  'placements', (SELECT coalesce(json_agg(json_build_object(
    'id', placement.id,
    'enrollmentId', coalesce(placement.source_enrollment_id, placement.enrollment_id),
    'risk', placement.exit_risk_active
  ) ORDER BY placement.id), '[]') FROM "SemesterPlacement" placement
    WHERE placement.student_id = student.id AND ${OPEN_PLACEMENT})
)`;

const FACTS = `SELECT student.id AS "studentId", ${REGISTRATION_FACTS} AS facts
FROM "Student" student WHERE student.id = ANY($1::uuid[]) AND student.deleted_at IS NULL
ORDER BY student.id`;

type StudentFacts = { studentId: string; facts: RegistrationFacts };
/** Without any lock: what would be done now. */
export async function planStudents(query: Query, studentIds: string[]): Promise<StudentPlan[]> {
  const rows = await query<StudentFacts>(FACTS, [studentIds]);
  return rows.map(({ studentId, facts }) => ({ ...planRegistrations(facts), studentId }));
}

type OtherEnd = { studentId: string; contractId: string; endsOn: string };
/** The registrations that would leave if this contract had another last day. */
export async function droppedWith(
  query: Query,
  { studentId, contractId, endsOn }: OtherEnd,
): Promise<string[]> {
  const rows = await query<StudentFacts>(FACTS, [[studentId]]);
  return rows.flatMap(({ facts }) => {
    const contracts = facts.contracts.map((row) =>
      row.id === contractId ? { ...row, endsOn } : row,
    );
    return planRegistrations({ ...facts, contracts }).drop;
  });
}

const PERIODS = "hashtextextended('registration-periods', 0)";
/**
 * Whoever changes a student's classes or contracts holds this first, shared, so the dates of a
 * semester stand still under them.
 */
export const KEEP_PERIODS = `pg_advisory_xact_lock_shared(${PERIODS})`;
/**
 * For whoever changes the dates of a semester: waits for the entries on their way, which are then
 * seen, and holds the next ones. The last lock before any student.
 */
export const HOLD_PERIODS = `pg_advisory_xact_lock(${PERIODS})`;

/** The same lock as every entry into a class and every contract; the order prevents deadlocks. */
export async function lockStudents(query: Query, studentIds: string[]): Promise<void> {
  await query(`SELECT ${KEEP_PERIODS} IS NULL AS locked`, []);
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
  await syncSemesters(query, studentIds);
  return plans;
}

export const SEMESTERS = `(SELECT coalesce(json_agg(json_build_object(
    'id', period.id, 'name', period.name, 'start', period.start_date, 'end', period.end_date
  ) ORDER BY period.start_date, period.id), '[]') FROM "Semester" period
  WHERE period.deleted_at IS NULL)`;
type SemesterLink = { registrationId: string; semesterId: string };
type Span = RegistrationSpan & { id: string; saved: string[] };
const SPANS = `SELECT ${SEMESTERS} AS semesters, (SELECT coalesce(json_agg(json_build_object(
    'id', reg.id, 'start', ${FIRST_DAY}, 'end', ${LAST_DAY},
    'classSemesterIds', ARRAY(SELECT DISTINCT class.semester_id FROM registration_enrollments link
      JOIN "Enrollment" stay ON stay.id = link.enrollment_id AND stay.deleted_at IS NULL
      JOIN "Class" class ON class.id = stay.class_id AND class.deleted_at IS NULL
      WHERE link.registration_id = reg.id),
    'saved', ARRAY(SELECT semester_id FROM registration_semesters WHERE registration_id = reg.id)
  )), '[]') FROM registrations reg
    LEFT JOIN "Contract" agreed ON agreed.registration_id = reg.id AND agreed.deleted_at IS NULL
    WHERE reg.deleted_at IS NULL
      AND ($1::uuid[] IS NULL OR reg.student_id = ANY($1::uuid[]))) AS spans`;

/** The semesters each registration is of; null for every student, once a semester changes. */
export async function syncSemesters(query: Query, studentIds: string[] | null): Promise<void> {
  const [read] = await query<{ semesters: SemesterDates[]; spans: Span[] }>(SPANS, [studentIds]);
  if (!read) return;
  const add: SemesterLink[] = [];
  const remove: SemesterLink[] = [];
  for (const { id: registrationId, saved, ...span } of read.spans) {
    const wanted = semestersWithComing(span, read.semesters).flatMap(({ id, recorded }) =>
      recorded ? [id] : [],
    );
    const row = (semesterId: string): SemesterLink => ({ registrationId, semesterId });
    add.push(...wanted.filter((id) => !saved.includes(id)).map((id) => row(id)));
    remove.push(...saved.filter((id) => !wanted.includes(id)).map((id) => row(id)));
  }
  const rows = 'json_to_recordset($1::json) AS row("registrationId" uuid, "semesterId" uuid)';
  if (remove.length > 0)
    await query(
      `DELETE FROM registration_semesters link USING ${rows}
       WHERE link.registration_id = row."registrationId" AND link.semester_id = row."semesterId"`,
      [JSON.stringify(remove)],
    );
  if (add.length > 0)
    await query(
      `INSERT INTO registration_semesters (registration_id, semester_id)
       SELECT "registrationId", "semesterId" FROM ${rows} ON CONFLICT DO NOTHING`,
      [JSON.stringify(add)],
    );
}

type Write = { plan: StudentPlan; runId: string | null };

// Nothing here moves updated_at, so a later change by anybody else can be told apart.
async function applyPlan(query: Query, { plan, runId }: Write): Promise<void> {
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
  await writeRisks(query, plan);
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
  // The contract says the period from now on, unless staff had agreed the very same one.
  const taken = plan.attach.filter((row) => !row.byHand);
  if (taken.length > 0)
    await query(
      `UPDATE registrations SET starts_on = NULL, ends_on = NULL, ended_on = NULL
       WHERE id = ANY($1::uuid[])`,
      [taken.map((row) => row.registrationId)],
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

async function writeRisks(query: Query, { raise, flags }: StudentPlan): Promise<void> {
  if (raise.length > 0)
    await query("UPDATE registrations SET risk = true WHERE id = ANY($1::uuid[])", [raise]);
  if (flags.length > 0)
    await query(
      `UPDATE "SemesterPlacement" SET exit_risk_active = made.active
       FROM json_to_recordset($1::json) AS made("placementId" uuid, active boolean)
       WHERE "SemesterPlacement".id = made."placementId"`,
      [JSON.stringify(flags)],
    );
}
