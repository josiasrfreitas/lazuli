// One student at a time: what create-registrations.mjs would create or undo, and the writing of it.
// Creating is the application's own function, so both always leave the same registrations.
import {
  lockStudents,
  planStudents,
  syncRegistrations,
} from "../../packages/db/src/registration-sync.ts";

// Edits by a version of the application that does not take the first lock wait on the rows.
const LOCKS = [
  'SELECT id FROM "Student" WHERE id = $1 FOR UPDATE',
  'SELECT id FROM "Contract" WHERE student_id = $1 ORDER BY id FOR NO KEY UPDATE',
  'SELECT id FROM "Enrollment" WHERE student_id = $1 ORDER BY id FOR SHARE',
  "SELECT id FROM registrations WHERE student_id = $1 ORDER BY id FOR UPDATE",
  `SELECT link.enrollment_id FROM registration_enrollments link
   JOIN "Enrollment" stay ON stay.id = link.enrollment_id AND stay.student_id = $1
   ORDER BY link.enrollment_id, link.registration_id FOR UPDATE OF link`,
];

export async function lockStudent(query, studentId) {
  await lockStudents(query, [studentId]);
  for (const sql of LOCKS) await query(sql, [studentId]);
}

/** Without any lock. Whatever is not certain goes to "pending" and is left alone. */
export async function planStudent(query, studentId) {
  const [plan] = await planStudents(query, [studentId]);
  return report(plan);
}

/** The student as they were and as the run leaves them: what an undo needs, and nothing else. */
export async function writeStudent(query, { studentId, runId }) {
  const before = await stateOf(query, studentId);
  const [plan] = await syncRegistrations(query, { studentIds: [studentId], runId });
  const after = await stateOf(query, studentId);
  if (JSON.stringify(before) !== JSON.stringify(after))
    await query(KEEP, [keyOf(runId, studentId), JSON.stringify({ before, after })]);
  return report(plan);
}

/** Every change on its own, in fixed words and identifiers. A student deleted meanwhile has none. */
function report(plan) {
  const { pending = [] } = plan ?? {};
  const rows = (name) => plan?.[name] ?? [];
  return {
    registrations: rows("create").map(({ id, reason }) => `create registration ${id}: ${reason}`),
    links: rows("link").map((row) => `link class ${row.enrollmentId} to ${row.registrationId}`),
    corrections: [
      ...rows("attach").map((row) => `put contract ${row.contractId} in ${row.registrationId}`),
      ...rows("attach")
        .filter(({ byHand }) => !byHand)
        .map((row) => `clear the dates of registration ${row.registrationId}, now in its contract`),
      ...rows("update").map((row) => `correct the period or renewal of registration ${row.id}`),
      ...rows("unlink").map((row) => `unlink class ${row.enrollmentId} of ${row.registrationId}`),
      ...rows("drop").map((id) => `remove registration ${id}, taken over by its contract`),
      ...rows("raise").map((id) => `bring the open risk to registration ${id}`),
      ...rows("flags").map(
        (row) => `${row.active ? "open" : "hand over"} the risk of proposal ${row.placementId}`,
      ),
    ],
    pending,
  };
}

// Kept as an activity record that no screen shows, so it needs no table of its own.
const keyOf = (runId, studentId) => `registrations-backfill:${runId}:${studentId}`;
const KEEP = `
INSERT INTO "ActivityEvent" (id, created_at, updated_at, deleted_at, actor_name, area, action, title,
  subject_type, subject_name, description, deduplication_key)
VALUES (gen_random_uuid(), now(), now(), now(), 'create-registrations', 'STUDENTS',
  'registrations.backfill', 'Matrículas anteriores', 'school', 'Matrículas', $2, $1)`;
export const OF_RUN = `
SELECT split_part(deduplication_key, ':', 3) AS id FROM "ActivityEvent"
WHERE deduplication_key LIKE 'registrations-backfill:' || $2 || ':%'
  AND split_part(deduplication_key, ':', 3) > $1 ORDER BY 1`;

/** All that a run may touch, and what somebody may have rested on it since. */
const STATE = `
SELECT json_build_object(
  'registrations', (SELECT coalesce(json_agg(reg ORDER BY reg.id), '[]')
    FROM registrations reg WHERE reg.student_id = $1),
  'links', (SELECT coalesce(json_agg(link ORDER BY link.registration_id, link.enrollment_id), '[]')
    FROM registration_enrollments link JOIN registrations reg ON reg.id = link.registration_id
    WHERE reg.student_id = $1),
  'contracts', (SELECT coalesce(json_agg(json_build_object('id', id, 'registration_id', registration_id)
    ORDER BY id), '[]') FROM "Contract" WHERE student_id = $1),
  'placements', (SELECT coalesce(json_agg(json_build_object('id', id, 'risk', exit_risk_active)
    ORDER BY id), '[]') FROM "SemesterPlacement" WHERE student_id = $1),
  'orders', (SELECT coalesce(json_agg(json_build_object('id', orders.id, 'registration', reg.id)
    ORDER BY orders.id), '[]') FROM "Order" orders
    JOIN registrations reg ON reg.id = orders.registration_id WHERE reg.student_id = $1),
  'changes', (SELECT coalesce(json_agg(change.id ORDER BY change.id), '[]')
    FROM student_ledger_changes change WHERE change.student_id = $1 AND EXISTS (
      SELECT 1 FROM registrations reg WHERE reg.student_id = $1
        AND (strpos(change.enrollments::text, reg.id::text) > 0
          OR strpos(change.charges::text, reg.id::text) > 0)))
) AS state`;

async function stateOf(query, studentId) {
  const [{ state }] = await query(STATE, [studentId]);
  return state;
}

/**
 * What brings the student back to how they were before the run. It is all or nothing: when anything
 * the run left was changed since, by staff, by the application or by a later run, only a person can
 * tell what should stay.
 */
export async function planUndo(query, { studentId, runId }) {
  const [kept] = await query(
    'SELECT description FROM "ActivityEvent" WHERE deduplication_key = $1',
    [keyOf(runId, studentId)],
  );
  const nothing = { registrations: [], links: [], corrections: [], pending: [] };
  if (!kept) return nothing;
  const { before, after } = JSON.parse(kept.description);
  if (JSON.stringify(await stateOf(query, studentId)) !== JSON.stringify(after))
    return {
      ...nothing,
      pending: [{ kind: "student", id: studentId, reason: "CHANGED_AFTERWARDS", contracts: [] }],
    };
  const back = {
    registrations: difference(before.registrations, after.registrations),
    links: difference(before.links, after.links, linkKey),
    contracts: difference(before.contracts, after.contracts),
    placements: difference(before.placements, after.placements),
  };
  const { registrations, links, contracts, placements } = back;
  return {
    registrations: registrations.gone.map(({ id }) => `remove registration ${id}`),
    links: links.gone.map((row) => `unlink class ${row.enrollment_id} of ${row.registration_id}`),
    corrections: [
      ...registrations.back.map(({ id }) => `bring registration ${id} back as it was`),
      ...links.back.map((row) => `link class ${row.enrollment_id} to ${row.registration_id} again`),
      ...contracts.back
        .filter((row) => !registrations.gone.some(({ id }) => id === registrationIn(after, row.id)))
        .map(({ id }) => `bring contract ${id} back as it was`),
      ...placements.back.map(({ id }) => `bring the risk of proposal ${id} back as it was`),
    ],
    pending: [],
    back,
  };
}

const linkKey = (row) => `${row.registration_id} ${row.enrollment_id}`;
const registrationIn = ({ contracts }, contractId) =>
  contracts.find(({ id }) => id === contractId)?.registration_id;

/** "back" is what has to be as it was; "gone", what was not there. */
function difference(before, after, key = ({ id }) => id) {
  const [then, now] = [before, after].map((rows) => new Map(rows.map((row) => [key(row), row])));
  return {
    back: before.filter((row) => JSON.stringify(now.get(key(row))) !== JSON.stringify(row)),
    gone: after.filter((row) => !then.has(key(row))),
  };
}

const COLUMNS =
  "created_at updated_at deleted_at student_id starts_on ends_on ended_on renewed_from_id risk created_by_id updated_by_id backfill_run_id backfill_reason".split(
    " ",
  );
const RESTORE = `
INSERT INTO registrations (id, ${COLUMNS.join(", ")})
SELECT id, ${COLUMNS.join(", ")} FROM json_populate_recordset(NULL::registrations, $1::json)
ON CONFLICT (id) DO UPDATE SET ${COLUMNS.map((name) => `${name} = excluded.${name}`).join(", ")}`;

export async function writeUndo(query, { studentId, runId, plan: { back } }) {
  if (!back) return;
  const { registrations, links, contracts, placements } = back;
  await query(
    `DELETE FROM registration_enrollments link
     USING json_populate_recordset(NULL::registration_enrollments, $1::json) gone
     WHERE link.registration_id = gone.registration_id AND link.enrollment_id = gone.enrollment_id`,
    [JSON.stringify([...links.gone, ...links.back])],
  );
  await query('UPDATE "Contract" SET registration_id = NULL WHERE id = ANY($1::uuid[])', [
    contracts.back.map(({ id }) => id),
  ]);
  await query(RESTORE, [JSON.stringify(registrations.back)]);
  await query(
    `UPDATE "Contract" SET registration_id = was.registration_id
     FROM json_to_recordset($1::json) AS was(id uuid, registration_id uuid)
     WHERE "Contract".id = was.id`,
    [JSON.stringify(contracts.back)],
  );
  await query("DELETE FROM registrations WHERE id = ANY($1::uuid[])", [
    registrations.gone.map(({ id }) => id),
  ]);
  await query(
    `INSERT INTO registration_enrollments
     SELECT * FROM json_populate_recordset(NULL::registration_enrollments, $1::json)`,
    [JSON.stringify(links.back)],
  );
  await query(
    `UPDATE "SemesterPlacement" SET exit_risk_active = was.risk
     FROM json_to_recordset($1::json) AS was(id uuid, risk boolean)
     WHERE "SemesterPlacement".id = was.id`,
    [JSON.stringify(placements.back)],
  );
  await query('DELETE FROM "ActivityEvent" WHERE deduplication_key = $1', [
    keyOf(runId, studentId),
  ]);
}
