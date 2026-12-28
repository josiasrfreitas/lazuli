// Links the entries of receipts and negotiations recorded before "role" existed, including those
// the previous version wrote between the migration and the switch. It only fills in empty links,
// in short batches under the same lock as the app, so it can run again at any time.
// Exit codes: 0 everything linked, 1 it failed, 3 some entries need a person to look at them.
import { createRequire } from "node:module";
import { linkAdjustments } from "../../packages/db/src/adjustment-links.mjs";

const require = createRequire(new URL("../../packages/db/package.json", import.meta.url));
const { Client } = require("pg");

const BATCH_SIZE = 200;
const ATTEMPTS = 5;
const LOCK_NOT_AVAILABLE = "55P03";
const DEADLOCK = "40P01";
const NEEDS_REVIEW = 3;

async function linkBatch(client, ids) {
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL lock_timeout = '3s'");
    await client.query('SELECT id FROM "Installment" WHERE id = ANY($1) ORDER BY id FOR UPDATE', [
      ids,
    ]);
    const result = await linkAdjustments(
      async (sql, values) => (await client.query(sql, values)).rows,
      ids,
    );
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

/** Staff may hold an installment for a moment; the batch is small, so it is simply tried again. */
async function linkPatiently(client, ids) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await linkBatch(client, ids);
    } catch (error) {
      const busy = error.code === LOCK_NOT_AVAILABLE || error.code === DEADLOCK;
      if (!busy || attempt === ATTEMPTS) throw error;
    }
  }
}

/** Only identifiers and counts: the output of a deploy is no place for personal data. */
function report(linked, pending) {
  if (pending.length === 0) {
    console.log(`PASS: ${linked} entries linked`);
    return;
  }
  const tied = pending.filter((row) => row.owners.length > 0).length;
  console.log(
    `REVIEW: ${linked} entries linked, ${pending.length} left as they were (${tied} tied, ${pending.length - tied} without a source)`,
  );
  for (const id of new Set(pending.map((row) => row.installmentId))) {
    const rows = pending.filter((row) => row.installmentId === id);
    const tiedHere = rows.filter((row) => row.owners.length > 0).length;
    console.log(`installment ${id}: ${tiedHere} tied, ${rows.length - tiedHere} without a source`);
  }
  process.exitCode = NEEDS_REVIEW;
}

const client = new Client({ connectionString: process.env.DATABASE_URL });
try {
  await client.connect();
  let last = "00000000-0000-0000-0000-000000000000";
  let linked = 0;
  const pending = [];
  for (;;) {
    const { rows } = await client.query(
      `SELECT DISTINCT "installment_id" AS id FROM "InstallmentAdjustment"
       WHERE "role" IS NULL AND "deleted_at" IS NULL AND "installment_id" > $1
       ORDER BY 1 LIMIT ${BATCH_SIZE}`,
      [last],
    );
    if (rows.length === 0) break;
    const ids = rows.map((row) => row.id);
    const batch = await linkPatiently(client, ids);
    linked += batch.linked;
    pending.push(...batch.pending);
    last = ids.at(-1);
  }
  report(linked, pending);
} catch (error) {
  // Only the code: messages may carry connection details.
  console.error(`Linking failed (${error.code ?? "unknown"}); it is safe to run again.`);
  process.exitCode = 1;
} finally {
  await client.end();
}
