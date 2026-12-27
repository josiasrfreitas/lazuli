// Links the entries of receipts and negotiations recorded before "role" existed, including those
// the previous version wrote between the migration and the switch. It only fills in empty links,
// in short batches under the same lock as the app, so it can run again at any time.
import { createRequire } from "node:module";

const require = createRequire(new URL("../../packages/db/package.json", import.meta.url));
const { Client } = require("pg");

const BATCH_SIZE = 200;
const ATTEMPTS = 5;
const LOCK_NOT_AVAILABLE = "55P03";
const DEADLOCK = "40P01";

const RECEIPT_ENTRIES = `(VALUES
  ('INTEREST', false, 'Juros contratuais', 'RECEIPT_INTEREST'),
  ('DISCOUNT', false, 'Pontualidade contratual', 'RECEIPT_PUNCTUALITY'),
  ('DISCOUNT', false, 'Desconto de pontualidade concedido fora do prazo', 'RECEIPT_PUNCTUALITY'),
  ('LATE_FEE', true, 'Multa informada no recebimento', 'RECEIPT_LATE_FEE'),
  ('INTEREST', true, 'Juros informados no recebimento', 'RECEIPT_TYPED_INTEREST'),
  ('CORRECTION', true, 'Juros contratuais substituídos pelos juros informados', 'RECEIPT_REPLACED_INTEREST'),
  ('CORRECTION', true, 'Juros contratuais dispensados no recebimento', 'RECEIPT_REPLACED_INTEREST'),
  ('CORRECTION', true, 'Encargos perdoados com o desconto de pontualidade', 'RECEIPT_FORGIVENESS'),
  ('CORRECTION', true, 'Encargos perdoados no recebimento', 'RECEIPT_FORGIVENESS')
) AS known("type", "charge_only", "reason", "role")`;

// A negotiation wrote its entries right before itself: of those that match, the newest is its own.
const LINK_AGREEMENTS = `
UPDATE "InstallmentAdjustment" entry
SET "agreement_id" = found."agreement_id",
    "role" = (CASE found."type" WHEN 'INTEREST' THEN 'AGREEMENT_INTEREST'
      ELSE 'AGREEMENT_FORGIVENESS' END)::"InstallmentAdjustmentRole"
FROM (
  SELECT DISTINCT ON (agreement."id", made."type")
    made."id", made."type"::text AS "type", agreement."id" AS "agreement_id"
  FROM "InstallmentAgreement" agreement
  JOIN "InstallmentAdjustment" made
    ON made."installment_id" = agreement."installment_id"
   AND made."role" IS NULL
   AND made."effective_date" = agreement."effective_date"
   AND made."created_at" <= agreement."created_at"
   AND (
     (made."type" = 'INTEREST' AND NOT made."charge_only" AND made."reason" = 'Juros apurados na tratativa')
     OR (made."type" = 'CORRECTION' AND made."charge_only" AND made."reason" = agreement."reason"
         AND agreement."reduction_cents" > 0 AND made."amount_cents" = -agreement."reduction_cents")
   )
  WHERE agreement."installment_id" = ANY($1)
    AND NOT EXISTS (
      SELECT 1 FROM "InstallmentAdjustment" linked
      WHERE linked."agreement_id" = agreement."id" AND linked."type" = made."type"
        AND linked."role" IN ('AGREEMENT_INTEREST', 'AGREEMENT_FORGIVENESS')
    )
    AND NOT EXISTS (
      SELECT 1 FROM "InstallmentAgreement" earlier
      WHERE earlier."installment_id" = agreement."installment_id"
        AND earlier."created_at" >= made."created_at"
        AND earlier."created_at" < agreement."created_at"
    )
  ORDER BY agreement."id", made."type", made."created_at" DESC, made."id"
) found
WHERE entry."id" = found."id"`;

// A receipt wrote its entries before itself: they belong to the first one of that date after them.
const LINK_RECEIPTS = `
UPDATE "InstallmentAdjustment" entry
SET "payment_allocation_id" = receipt."id", "role" = receipt."role"::"InstallmentAdjustmentRole"
FROM (
  SELECT made."id" AS "entry_id", first."id", known."role"
  FROM "InstallmentAdjustment" made
  JOIN ${RECEIPT_ENTRIES}
    ON known."type" = made."type"::text
   AND known."charge_only" = made."charge_only"
   AND known."reason" = made."reason"
  CROSS JOIN LATERAL (
    SELECT allocation."id"
    FROM "PaymentAllocation" allocation
    JOIN "PaymentEntry" payment ON payment."id" = allocation."payment_entry_id"
    WHERE allocation."installment_id" = made."installment_id"
      AND payment."date" = made."effective_date"
      AND payment."created_at" >= made."created_at"
    ORDER BY payment."created_at", allocation."id"
    LIMIT 1
  ) first
  WHERE made."role" IS NULL AND made."installment_id" = ANY($1)
) receipt
WHERE entry."id" = receipt."entry_id"`;

const KEEP_GRANTS = `
UPDATE "PaymentAllocation" allocation
SET "grants_punctuality" = true
FROM "InstallmentAdjustment" entry
WHERE entry."payment_allocation_id" = allocation."id"
  AND entry."installment_id" = ANY($1)
  AND entry."role" = 'RECEIPT_PUNCTUALITY'
  AND entry."reason" = 'Desconto de pontualidade concedido fora do prazo'
  AND NOT allocation."grants_punctuality"`;

async function linkBatch(client, ids) {
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL lock_timeout = '3s'");
    await client.query('SELECT id FROM "Installment" WHERE id = ANY($1) ORDER BY id FOR UPDATE', [
      ids,
    ]);
    const agreements = await client.query(LINK_AGREEMENTS, [ids]);
    const receipts = await client.query(LINK_RECEIPTS, [ids]);
    await client.query(KEEP_GRANTS, [ids]);
    await client.query("COMMIT");
    return agreements.rowCount + receipts.rowCount;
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

const client = new Client({ connectionString: process.env.DATABASE_URL });
try {
  await client.connect();
  let last = "00000000-0000-0000-0000-000000000000";
  let linked = 0;
  for (;;) {
    const { rows } = await client.query(
      `SELECT DISTINCT "installment_id" AS id FROM "InstallmentAdjustment"
       WHERE "role" IS NULL AND "installment_id" > $1 ORDER BY 1 LIMIT ${BATCH_SIZE}`,
      [last],
    );
    if (rows.length === 0) break;
    const ids = rows.map((row) => row.id);
    linked += await linkPatiently(client, ids);
    last = ids.at(-1);
  }
  console.log(`PASS: ${linked} entries linked`);
} catch (error) {
  // Only the code: messages may carry connection details.
  console.error(`Linking failed (${error.code ?? "unknown"}); it is safe to run again.`);
  process.exitCode = 1;
} finally {
  await client.end();
}
