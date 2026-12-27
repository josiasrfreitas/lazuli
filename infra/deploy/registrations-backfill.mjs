// One student at a time: what create-registrations.mjs would create or undo, and the writing of it.
// Classes follow the same rule as the student's page, so the page shows the same before and after.
import { linkClasses } from "../../packages/domain/src/registration-links.ts";

// Taken before reading, so nothing below changes until the end of the transaction: new contracts,
// classes and registrations wait on the student, and edits wait on their own rows.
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
  for (const sql of LOCKS) await query(sql, [studentId]);
}

// The same rows, dates and exclusions as the page's own reading (student-ledger-query.ts).
const FACTS = `
WITH live AS (SELECT * FROM registrations WHERE student_id = $1 AND deleted_at IS NULL)
SELECT
  (SELECT coalesce(json_agg(json_build_object(
    'id', id,
    'registrationId', (SELECT live.id FROM live WHERE live.id = contract.registration_id),
    'free', registration_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM registrations taken WHERE taken.id = contract.id),
    'renewedFromId', renewed_from_id,
    'start', starts_on,
    'end', coalesce((terminated_at AT TIME ZONE 'America/Sao_Paulo')::date, ends_on)
  ) ORDER BY id), '[]') FROM "Contract" contract
    WHERE student_id = $1 AND deleted_at IS NULL) AS contracts,
  (SELECT coalesce(json_agg(json_build_object(
    'id', stay.id,
    'from', stay.entry_date,
    'to', coalesce(stay.exit_date, greatest(period.end_date, stay.entry_date)),
    'exit', stay.exit_date,
    'free', NOT EXISTS (SELECT 1 FROM registrations taken WHERE taken.id = stay.id)
  ) ORDER BY stay.entry_date, stay.id), '[]')
    FROM "Enrollment" stay
    JOIN "Class" class ON class.id = stay.class_id AND class.deleted_at IS NULL
    JOIN "Semester" period ON period.id = class.semester_id
    WHERE stay.student_id = $1 AND stay.deleted_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM registration_enrollments link JOIN live ON live.id = link.registration_id
        WHERE link.enrollment_id = stay.id
      )) AS stays,
  (SELECT coalesce(json_agg(json_build_object('start', starts_on, 'end', ends_on)), '[]') FROM live
    WHERE NOT EXISTS (SELECT 1 FROM "Contract" WHERE registration_id = live.id)
      AND NOT EXISTS (SELECT 1 FROM registration_enrollments WHERE registration_id = live.id)
  ) AS waiting`;

/** What to create for a student. Whatever is not certain goes to "pending" and is left alone. */
export async function planStudent(query, studentId) {
  const [facts] = await query(FACTS, [studentId]);
  const plan = { registrations: [], links: [], pending: [] };
  const registrationOf = new Map();
  for (const { id, registrationId, free } of facts.contracts) {
    if (registrationId) registrationOf.set(id, registrationId);
    else if (free) registrationOf.set(id, id);
    // Somebody deleted its registration, or the id is in use: not for a script to decide.
    else plan.pending.push({ kind: "contract", id, reason: "REGISTRATION_DELETED", contracts: [] });
  }
  const links = linkClasses({
    contracts: facts.contracts.filter(({ start, end }) => start && end),
    stays: facts.stays,
  });
  const undated = facts.contracts.filter(({ start, end }) => !start || !end);
  for (const [index, link] of links.entries())
    placeStay(plan, { stay: facts.stays[index], link, undated, registrationOf, facts });
  addContracts(plan, { facts, registrationOf });
  return plan;
}

function placeStay(plan, { stay, link, undated, registrationOf, facts }) {
  const doubt = doubtAbout({ stay, link, undated, registrationOf, facts });
  if (doubt) {
    plan.pending.push({ kind: "class", id: stay.id, ...doubt });
    return;
  }
  if (link.contractIds.length > 0) {
    const reason = link.contractIds.length > 1 ? "THROUGH_RENEWAL" : "IN_TERM";
    for (const id of link.contractIds)
      plan.links.push({ registration_id: registrationOf.get(id), enrollment_id: stay.id, reason });
    return;
  }
  const reason = "CLASS_WITHOUT_CONTRACT";
  plan.links.push({ registration_id: stay.id, enrollment_id: stay.id, reason });
  plan.registrations.push({
    id: stay.id,
    starts_on: stay.from,
    ends_on: stay.to,
    ended_on: stay.exit,
    renewed_from_id: null,
    reason: `${reason}, classes: 1`,
  });
}

/** Why a class cannot be placed for certain; null when it can. */
function doubtAbout({ stay, link, undated, registrationOf, facts }) {
  const ids = (rows) => rows.map(({ id }) => id);
  if (link.reason === "SIMULTANEOUS_CONTRACTS") {
    const around = facts.contracts.filter(
      ({ start, end }) => start && end && start <= stay.to && end >= stay.from,
    );
    return { reason: link.reason, contracts: ids(around) };
  }
  if (undated.length > 0) return { reason: "CONTRACT_WITHOUT_DATES", contracts: ids(undated) };
  if (link.contractIds.length > 0) {
    const lost = link.contractIds.filter((id) => !registrationOf.has(id));
    return lost.length > 0 ? { reason: "REGISTRATION_DELETED", contracts: lost } : null;
  }
  if (!stay.free) return { reason: "REGISTRATION_DELETED", contracts: [] };
  if (stay.to < stay.from) return { reason: "DATES_REVERSED", contracts: [] };
  const awaited = facts.waiting.some(
    ({ start, end }) => (!start || start <= stay.to) && (!end || end >= stay.from),
  );
  return awaited ? { reason: "REGISTRATION_WITHOUT_CLASS", contracts: [] } : null;
}

function addContracts(plan, { facts, registrationOf }) {
  for (const { id, registrationId, free, renewedFromId } of facts.contracts) {
    if (registrationId || !free) continue;
    const classes = plan.links.filter((link) => link.registration_id === id).length;
    plan.registrations.push({
      id,
      contract_id: id,
      starts_on: null,
      ends_on: null,
      ended_on: null,
      renewed_from_id: registrationOf.get(renewedFromId) ?? null,
      reason: `CONTRACT, classes: ${classes}`,
    });
  }
}

export async function writePlan(query, { studentId, runId, plan }) {
  await query(
    `INSERT INTO registrations (id, created_at, updated_at, student_id, starts_on, ends_on, ended_on,
       renewed_from_id, backfill_run_id, backfill_reason)
     SELECT id, now(), now(), $1, starts_on, ends_on, ended_on, renewed_from_id, $2, reason
     FROM json_to_recordset($3::json) AS made(id uuid, starts_on date, ends_on date, ended_on date,
       renewed_from_id uuid, reason text)`,
    [studentId, runId, JSON.stringify(plan.registrations)],
  );
  await query(
    `UPDATE "Contract" SET registration_id = id
     WHERE id = ANY($1::uuid[]) AND registration_id IS NULL`,
    [plan.registrations.flatMap((row) => row.contract_id ?? [])],
  );
  await query(
    `INSERT INTO registration_enrollments
       (registration_id, enrollment_id, backfill_run_id, backfill_reason)
     SELECT registration_id, enrollment_id, $1, reason
     FROM json_to_recordset($2::json) AS made(registration_id uuid, enrollment_id uuid, reason text)`,
    [runId, JSON.stringify(plan.links)],
  );
}

// "changed" is anything that did not come from the run: an edit, a deletion, a charge, a contract
// put in or taken out, a renewal, or a class taken out (the reason keeps how many there were).
const MADE = `
SELECT made.id, made.renewed_from_id AS "renewedFromId",
  made.updated_at <> made.created_at OR made.deleted_at IS NOT NULL
  OR made.created_by_id IS NOT NULL OR made.updated_by_id IS NOT NULL
  OR EXISTS (SELECT 1 FROM "Order" WHERE registration_id = made.id)
  OR EXISTS (SELECT 1 FROM "Contract" WHERE registration_id = made.id AND id <> made.id)
  OR (made.backfill_reason LIKE 'CONTRACT,%' AND NOT EXISTS (
    SELECT 1 FROM "Contract" WHERE id = made.id AND registration_id = made.id))
  OR EXISTS (SELECT 1 FROM registrations renewal WHERE renewal.renewed_from_id = made.id
    AND renewal.backfill_run_id IS DISTINCT FROM $2::uuid)
  OR substring(made.backfill_reason FROM 'classes: ([0-9]+)$')::int <> (
    SELECT count(*) FROM registration_enrollments link
    WHERE link.registration_id = made.id AND link.backfill_run_id = $2::uuid) AS changed
FROM registrations made
WHERE made.student_id = $1 AND made.backfill_run_id = $2::uuid ORDER BY made.id`;

const LINKS = `
SELECT link.registration_id AS "registrationId", link.enrollment_id AS "enrollmentId",
  link.backfill_run_id IS NOT DISTINCT FROM $2::uuid AS "ofRun"
FROM registration_enrollments link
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
    `DELETE FROM registration_enrollments link USING json_to_recordset($2::json)
       AS gone("registrationId" uuid, "enrollmentId" uuid)
     WHERE link.registration_id = gone."registrationId"
       AND link.enrollment_id = gone."enrollmentId" AND link.backfill_run_id = $1`,
    [runId, JSON.stringify(plan.links)],
  );
  await query(
    'UPDATE "Contract" SET registration_id = NULL WHERE registration_id = ANY($1::uuid[])',
    [plan.registrations],
  );
  await query("DELETE FROM registrations WHERE id = ANY($1::uuid[]) AND backfill_run_id = $2", [
    plan.registrations,
    runId,
  ]);
}
