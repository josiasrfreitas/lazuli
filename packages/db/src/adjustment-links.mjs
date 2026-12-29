// The one rule that links entries written before "role" existed to the receipt or the negotiation
// that made them. Plain JavaScript because infra/deploy/link-adjustments.mjs runs without a build;
// the app uses it too, before a reversal or an undo.

// Waived charges used to be written as CORRECTION; rows of both kinds are matched.
const typeOf = (entry) =>
  `CASE ${entry}."type"::text WHEN 'CORRECTION' THEN 'DISCOUNT' ELSE ${entry}."type"::text END`;

const RECEIPT_ENTRIES = `(VALUES
  ('INTEREST', false, 'Juros contratuais', 'RECEIPT_INTEREST'),
  ('DISCOUNT', false, 'Pontualidade contratual', 'RECEIPT_PUNCTUALITY'),
  ('DISCOUNT', false, 'Desconto de pontualidade concedido fora do prazo', 'RECEIPT_PUNCTUALITY'),
  ('LATE_FEE', true, 'Multa informada no recebimento', 'RECEIPT_LATE_FEE'),
  ('INTEREST', true, 'Juros informados no recebimento', 'RECEIPT_TYPED_INTEREST'),
  ('DISCOUNT', true, 'Juros contratuais substituídos pelos juros informados', 'RECEIPT_REPLACED_INTEREST'),
  ('DISCOUNT', true, 'Juros contratuais dispensados no recebimento', 'RECEIPT_REPLACED_INTEREST'),
  ('DISCOUNT', true, 'Encargos perdoados com o desconto de pontualidade', 'RECEIPT_FORGIVENESS'),
  ('DISCOUNT', true, 'Encargos perdoados no recebimento', 'RECEIPT_FORGIVENESS')
) AS known("type", "charge_only", "reason", "role")`;

// Entries were always written right before their negotiation or receipt. So a negotiation owns the
// newest matching ones before it, and a receipt the ones it is the first of that date to follow.
// Equal times say nothing: every possible owner is listed, and "certain" is false.
const FIND_OWNERS = `
WITH agreed AS (
  SELECT made."id", made."installment_id", ${typeOf("made")} AS "type", agreement."id" AS "owner",
    rank() OVER (PARTITION BY agreement."id", ${typeOf("made")} ORDER BY made."created_at" DESC) AS "place"
  FROM "InstallmentAgreement" agreement
  JOIN "InstallmentAdjustment" made
    ON made."installment_id" = agreement."installment_id"
   AND made."role" IS NULL
   AND made."deleted_at" IS NULL
   AND made."effective_date" = agreement."effective_date"
   AND made."created_at" <= agreement."created_at"
   AND (
     (made."type" = 'INTEREST' AND NOT made."charge_only" AND made."reason" = 'Juros apurados na tratativa')
     OR (${typeOf("made")} = 'DISCOUNT' AND made."charge_only" AND made."reason" = agreement."reason"
         AND agreement."reduction_cents" > 0 AND made."amount_cents" = -agreement."reduction_cents")
   )
  WHERE agreement."installment_id" = ANY($1::uuid[])
    AND NOT EXISTS (
      SELECT 1 FROM "InstallmentAdjustment" linked
      WHERE linked."agreement_id" = agreement."id" AND ${typeOf("linked")} = ${typeOf("made")}
        AND linked."role" IN ('AGREEMENT_INTEREST', 'AGREEMENT_FORGIVENESS')
    )
    AND NOT EXISTS (
      SELECT 1 FROM "InstallmentAgreement" earlier
      WHERE earlier."installment_id" = agreement."installment_id"
        AND earlier."created_at" >= made."created_at"
        AND earlier."created_at" < agreement."created_at"
    )
), nearest AS (
  SELECT agreed.*, count(*) OVER (PARTITION BY "owner", "type") AS "rivals"
  FROM agreed WHERE "place" = 1
), by_agreement AS (
  SELECT "id", "installment_id",
    CASE "type" WHEN 'INTEREST' THEN 'AGREEMENT_INTEREST' ELSE 'AGREEMENT_FORGIVENESS' END AS "role",
    array_agg("owner"::text ORDER BY "owner") AS "owners",
    count(*) = 1 AND max("rivals") = 1 AS "certain"
  FROM nearest GROUP BY "id", "installment_id", "type"
), unclaimed AS (
  SELECT made.* FROM "InstallmentAdjustment" made
  WHERE made."installment_id" = ANY($1::uuid[]) AND made."role" IS NULL AND made."deleted_at" IS NULL
    AND NOT EXISTS (SELECT 1 FROM by_agreement WHERE by_agreement."id" = made."id")
), by_receipt AS (
  SELECT made."id", made."installment_id", known."role",
    coalesce(array_agg(receipt."id"::text ORDER BY receipt."id")
      FILTER (WHERE receipt."id" IS NOT NULL), '{}') AS "owners",
    count(receipt."id") = 1 AS "certain"
  FROM unclaimed made
  JOIN ${RECEIPT_ENTRIES}
    ON known."type" = ${typeOf("made")}
   AND known."charge_only" = made."charge_only"
   AND known."reason" = made."reason"
  LEFT JOIN LATERAL (
    SELECT first."id" FROM (
      SELECT allocation."id"
      FROM "PaymentAllocation" allocation
      JOIN "PaymentEntry" payment ON payment."id" = allocation."payment_entry_id"
      WHERE allocation."installment_id" = made."installment_id"
        AND payment."date" = made."effective_date"
        AND payment."created_at" >= made."created_at"
      ORDER BY payment."created_at"
      FETCH FIRST 1 ROW WITH TIES
    ) first
    -- A receipt that already has its own entries did not make this one.
    WHERE NOT EXISTS (
      SELECT 1 FROM "InstallmentAdjustment" linked
      WHERE linked."payment_allocation_id" = first."id" AND linked."role"::text LIKE 'RECEIPT%'
    )
  ) receipt ON true
  GROUP BY made."id", made."installment_id", known."role"
)
SELECT "id"::text AS "entryId", "installment_id"::text AS "installmentId", "role", "owners", "certain"
FROM by_agreement
UNION ALL
SELECT "id"::text, "installment_id"::text, "role", "owners", "certain" FROM by_receipt
UNION ALL
SELECT "id"::text, "installment_id"::text, 'AGREEMENT_INTEREST', '{}'::text[], false FROM unclaimed
WHERE "type" = 'INTEREST' AND NOT "charge_only" AND "reason" = 'Juros apurados na tratativa'
ORDER BY 2, 1`;

const LINK = `
UPDATE "InstallmentAdjustment" entry
SET "role" = found."role"::"InstallmentAdjustmentRole",
    "agreement_id" = CASE WHEN found."role" LIKE 'AGREEMENT%' THEN found."owner"::uuid END,
    "payment_allocation_id" = CASE WHEN found."role" LIKE 'RECEIPT%' THEN found."owner"::uuid END
FROM unnest($1::text[], $2::text[], $3::text[]) AS found("id", "role", "owner")
WHERE entry."id" = found."id"::uuid
RETURNING entry."id"::text AS "entryId"`;

const KEEP_GRANTS = `
UPDATE "PaymentAllocation" allocation
SET "grants_punctuality" = true
FROM "InstallmentAdjustment" entry
WHERE entry."payment_allocation_id" = allocation."id"
  AND entry."installment_id" = ANY($1::uuid[])
  AND entry."role" = 'RECEIPT_PUNCTUALITY'
  AND entry."reason" = 'Desconto de pontualidade concedido fora do prazo'
  AND NOT allocation."grants_punctuality"
RETURNING allocation."id"::text AS "allocationId"`;

/**
 * Links what is certain and returns the rest untouched. Run it inside a transaction that holds the
 * installments' lock; it only fills in empty links, so repeating it changes nothing.
 */
export async function linkAdjustments(query, installmentIds) {
  const found = await query(FIND_OWNERS, [installmentIds]);
  const certain = found.filter((row) => row.certain);
  if (certain.length > 0) {
    await query(LINK, [
      certain.map((row) => row.entryId),
      certain.map((row) => row.role),
      certain.map((row) => row.owners[0]),
    ]);
    await query(KEEP_GRANTS, [installmentIds]);
  }
  return { linked: certain.length, pending: found.filter((row) => !row.certain) };
}
