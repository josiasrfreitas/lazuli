// Creates the registration (matrícula) of every contract and class recorded before it existed.
//   node infra/deploy/create-registrations.mjs                       only says what it would do
//   node infra/deploy/create-registrations.mjs --write               does it, and prints the run id
//   node infra/deploy/create-registrations.mjs --undo <run> [--write]
// Exit codes: 0 nothing left to decide, 1 it failed, 3 some cases need a person to look at them.
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import {
  lockStudent,
  planStudent,
  planUndo,
  writeStudent,
  writeUndo,
} from "./registrations-backfill.mjs";

const require = createRequire(new URL("../../packages/db/package.json", import.meta.url));
const { Client } = require("pg");

const PAGE_SIZE = 200;
const ATTEMPTS = 5;
const RETRY_MS = 200;
const LOCK_NOT_AVAILABLE = "55P03";
const DEADLOCK = "40P01";
const NEEDS_REVIEW = 3;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;

const EXISTING = `
SELECT id FROM "Student" student WHERE deleted_at IS NULL AND id > $1 AND (
  EXISTS (SELECT 1 FROM "Contract" WHERE student_id = student.id AND deleted_at IS NULL)
  OR EXISTS (SELECT 1 FROM "Enrollment" WHERE student_id = student.id AND deleted_at IS NULL)
) ORDER BY id LIMIT ${PAGE_SIZE}`;
const OF_RUN = `
SELECT id FROM "Student" student WHERE id > $1 AND (
  EXISTS (SELECT 1 FROM registrations WHERE student_id = student.id AND backfill_run_id = $2)
  OR EXISTS (SELECT 1 FROM registration_enrollments link
    JOIN "Enrollment" stay ON stay.id = link.enrollment_id
    WHERE stay.student_id = student.id AND link.backfill_run_id = $2)
) ORDER BY id LIMIT ${PAGE_SIZE}`;

const { values: options } = parseArgs({
  options: { write: { type: "boolean", default: false }, undo: { type: "string" } },
});
const undoing = options.undo !== undefined;
if (undoing && !UUID.test(options.undo)) {
  console.error("--undo needs the run id printed when it was written.");
  process.exit(1);
}
const runId = options.undo ?? randomUUID();
// The server itself refuses any write of a simulation, whatever this script asks for.
const client = new Client({
  connectionString: process.env.DATABASE_URL,
  ...(options.write ? {} : { options: "-c default_transaction_read_only=on" }),
});
const query = async (sql, values) => (await client.query(sql, values)).rows;
const planFor = (studentId) =>
  undoing ? planUndo(query, { studentId, runId }) : planStudent(query, studentId);
const isEmpty = (plan) =>
  plan.registrations.length === 0 && plan.links.length === 0 && !plan.corrections;

/** Planned again under the lock, since anything may have changed since the first look. */
async function saveStudent(studentId) {
  await client.query("BEGIN");
  try {
    // Shorter than the server's own deadlock check, so this script always gives way first.
    await client.query("SET LOCAL lock_timeout = '500ms'");
    await lockStudent(query, studentId);
    const plan = undoing
      ? await planUndo(query, { studentId, runId })
      : await writeStudent(query, { studentId, runId });
    if (undoing) await writeUndo(query, { runId, plan });
    await client.query("COMMIT");
    return plan;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

/** Whoever is working on the student goes first; the next run picks up what stayed behind. */
async function settleStudent(studentId) {
  const plan = await planFor(studentId);
  if (!options.write || isEmpty(plan)) return plan;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      return await saveStudent(studentId);
    } catch (error) {
      if (error.code !== LOCK_NOT_AVAILABLE && error.code !== DEADLOCK) throw error;
      await delay(RETRY_MS * attempt);
    }
  }
  const busy = { kind: "student", id: studentId, reason: "IN_USE", contracts: [] };
  return { registrations: [], links: [], pending: [busy] };
}

/** Only identifiers, counts and fixed words: this output is no place for personal data. */
function describe(studentId, plan) {
  if (!options.write)
    for (const row of plan.registrations)
      console.log(
        undoing
          ? `would remove registration ${row} of student ${studentId}`
          : `would create registration ${row.id} of student ${studentId}: ${row.reason}`,
      );
  for (const { kind, id, reason, contracts } of plan.pending) {
    const around = contracts.length > 0 ? ` (contracts ${contracts.join(", ")})` : "";
    const owner = kind === "student" ? "" : ` of student ${studentId}`;
    console.log(`review ${kind} ${id}${owner}: ${reason}${around}`);
  }
}

try {
  await client.connect();
  if (!options.write) {
    const [{ transaction_read_only: readOnly }] = await query("SHOW transaction_read_only");
    if (readOnly !== "on") throw new Error();
    console.log("SIMULATION: this connection cannot write; use --write to do it");
  } else if (!undoing) console.log(`run ${runId}`);
  const total = { registrations: 0, links: 0, pending: 0 };
  let last = "00000000-0000-0000-0000-000000000000";
  for (;;) {
    const students = await query(undoing ? OF_RUN : EXISTING, undoing ? [last, runId] : [last]);
    if (students.length === 0) break;
    for (const { id } of students) {
      const plan = await settleStudent(id);
      describe(id, plan);
      for (const key of Object.keys(total)) total[key] += plan[key].length;
    }
    last = students.at(-1).id;
  }
  const verb = undoing ? "removed" : "created";
  const done = `${total.registrations} registrations and ${total.links} class links ${options.write ? verb : `to be ${verb}`}`;
  console.log(
    total.pending === 0 ? `PASS: ${done}` : `REVIEW: ${done}, ${total.pending} left to decide`,
  );
  if (total.pending > 0) process.exitCode = NEEDS_REVIEW;
} catch (error) {
  // Only the code: messages may carry connection details or data. Each student is all or nothing.
  console.error(
    `Failed (${error.code ?? "unknown"}); what was written stays, and it is safe to run again.`,
  );
  process.exitCode = 1;
} finally {
  await client.end();
}
