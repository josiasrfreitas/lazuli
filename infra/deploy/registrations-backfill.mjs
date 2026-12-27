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

/** What to create for a student. Whatever is not certain goes to "pending" and is left alone. */
export async function planStudent(query, studentId) {
  const [plan] = await planStudents(query, [studentId]);
  return report(plan);
}

export async function writeStudent(query, { studentId, runId }) {
  const [plan] = await syncRegistrations(query, { studentIds: [studentId], runId });
  return report(plan);
}

/** A student deleted meanwhile has no plan. */
function report(plan) {
  if (!plan) return { registrations: [], links: [], pending: [], corrections: 0 };
  const { create, link, pending, attach, update, drop, unlink, risks } = plan;
  const corrections = [attach, update, drop, unlink].flat().length + risks;
  return { registrations: create, links: link, pending, corrections };
}

// "changed" is anything that did not come from the application's own linking: an edit, a deletion,
// a risk, a charge, a contract put in or taken out, a class linked by hand or a renewal by hand.
const MADE = `
SELECT made.id, made.renewed_from_id AS "renewedFromId",
  made.updated_at <> made.created_at OR made.deleted_at IS NOT NULL OR made.risk
  OR made.created_by_id IS NOT NULL OR made.updated_by_id IS NOT NULL
  OR EXISTS (SELECT 1 FROM "Order" WHERE registration_id = made.id)
  OR EXISTS (SELECT 1 FROM student_ledger_changes change WHERE change.student_id = made.student_id
    AND (strpos(change.enrollments::text, made.id::text) > 0
      OR strpos(change.charges::text, made.id::text) > 0))
  OR EXISTS (SELECT 1 FROM "Contract" WHERE registration_id = made.id AND id <> made.id)
  OR (made.backfill_reason = 'CONTRACT' AND NOT EXISTS (
    SELECT 1 FROM "Contract" WHERE id = made.id AND registration_id = made.id))
  OR EXISTS (SELECT 1 FROM registration_enrollments
    WHERE registration_id = made.id AND backfill_reason IS NULL)
  OR EXISTS (SELECT 1 FROM registrations renewal WHERE renewal.renewed_from_id = made.id
    AND renewal.backfill_reason IS NULL) AS changed
FROM registrations made
WHERE made.student_id = $1 AND made.backfill_run_id = $2::uuid ORDER BY made.id`;

const LINKS = `
SELECT link.registration_id AS "registrationId", link.enrollment_id AS "enrollmentId",
  link.backfill_reason IS NOT NULL AND made.backfill_run_id IS NOT DISTINCT FROM $2::uuid AS "ofRun"
FROM registration_enrollments link
JOIN registrations made ON made.id = link.registration_id
JOIN "Enrollment" stay ON stay.id = link.enrollment_id AND stay.student_id = $1`;

/**
 * What an undo removes. A registration somebody changed stays, and so does what it leans on: the
 * one it renews and the ones that share a class with it, or the page would lose part of the story.
 */
export async function planUndo(query, { studentId, runId }) {
  const made = await query(MADE, [studentId, runId]);
  const links = await query(LINKS, [studentId, runId]);
  const kept = new Set(made.filter((row) => row.changed).map((row) => row.id));
  const isTouched = (enrollmentId) =>
    links.some(
      (link) =>
        link.enrollmentId === enrollmentId && (!link.ofRun || kept.has(link.registrationId)),
    );
  for (let before = -1; before !== kept.size;) {
    before = kept.size;
    for (const { id, renewedFromId } of made) {
      if (kept.has(id) && made.some((row) => row.id === renewedFromId)) kept.add(renewedFromId);
      if (links.some((link) => link.registrationId === id && isTouched(link.enrollmentId)))
        kept.add(id);
    }
  }
  return {
    registrations: made.filter((row) => !kept.has(row.id)).map((row) => row.id),
    links: links.filter((link) => link.ofRun && !isTouched(link.enrollmentId)),
    pending: made
      .filter((row) => kept.has(row.id))
      .map(({ id, changed }) => ({
        kind: "registration",
        id,
        reason: changed ? "CHANGED_AFTERWARDS" : "USED_BY_A_CHANGED_ONE",
        contracts: [],
      })),
  };
}

export async function writeUndo(query, { runId, plan }) {
  await query(
    `DELETE FROM registration_enrollments link USING json_to_recordset($1::json)
       AS gone("registrationId" uuid, "enrollmentId" uuid)
     WHERE link.registration_id = gone."registrationId"
       AND link.enrollment_id = gone."enrollmentId" AND link.backfill_reason IS NOT NULL`,
    [JSON.stringify(plan.links)],
  );
  await query(
    'UPDATE "Contract" SET registration_id = NULL WHERE registration_id = ANY($1::uuid[])',
    [plan.registrations],
  );
  await query(
    "UPDATE registrations SET renewed_from_id = NULL WHERE renewed_from_id = ANY($1::uuid[])",
    [plan.registrations],
  );
  await query("DELETE FROM registrations WHERE id = ANY($1::uuid[]) AND backfill_run_id = $2", [
    plan.registrations,
    runId,
  ]);
}
