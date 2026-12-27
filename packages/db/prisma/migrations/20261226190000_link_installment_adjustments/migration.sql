-- Entries made by a receipt or a negotiation point to it instead of being found by their text.
CREATE TYPE "InstallmentAdjustmentRole" AS ENUM (
  'RECEIPT_INTEREST', 'RECEIPT_PUNCTUALITY', 'RECEIPT_LATE_FEE', 'RECEIPT_TYPED_INTEREST',
  'RECEIPT_REPLACED_INTEREST', 'RECEIPT_FORGIVENESS', 'AGREEMENT_INTEREST',
  'AGREEMENT_FORGIVENESS', 'BACKDATED_INTEREST', 'BACKDATED_FORGIVENESS'
);
ALTER TABLE "PaymentAllocation" ADD COLUMN "grants_punctuality" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "InstallmentAdjustment"
  ADD COLUMN "role" "InstallmentAdjustmentRole",
  ADD COLUMN "payment_allocation_id" UUID,
  ADD COLUMN "agreement_id" UUID;
CREATE INDEX "InstallmentAdjustment_payment_allocation_id_idx" ON "InstallmentAdjustment"("payment_allocation_id");
CREATE INDEX "InstallmentAdjustment_agreement_id_idx" ON "InstallmentAdjustment"("agreement_id");

-- Existing rows: only the new columns are filled in. A negotiation wrote its entries right before
-- itself, so of the ones that match it the newest is its own; the rest is left for the receipts.
UPDATE "InstallmentAdjustment" entry
SET "role" = found."role", "agreement_id" = found."agreement_id"
FROM (
  SELECT DISTINCT ON (agreement."id", made."type")
    made."id",
    agreement."id" AS "agreement_id",
    (CASE made."type" WHEN 'INTEREST' THEN 'AGREEMENT_INTEREST' ELSE 'AGREEMENT_FORGIVENESS' END)::"InstallmentAdjustmentRole" AS "role"
  FROM "InstallmentAgreement" agreement
  JOIN "InstallmentAdjustment" made
    ON made."installment_id" = agreement."installment_id"
   AND made."effective_date" = agreement."effective_date"
   AND made."created_at" <= agreement."created_at"
   AND (
     (made."type" = 'INTEREST' AND NOT made."charge_only" AND made."reason" = 'Juros apurados na tratativa')
     OR (made."type" = 'CORRECTION' AND made."charge_only" AND made."reason" = agreement."reason"
         AND agreement."reduction_cents" > 0 AND made."amount_cents" = -agreement."reduction_cents")
   )
  WHERE NOT EXISTS (
    SELECT 1 FROM "InstallmentAgreement" between_them
    WHERE between_them."installment_id" = agreement."installment_id"
      AND between_them."created_at" >= made."created_at"
      AND between_them."created_at" < agreement."created_at"
  )
  ORDER BY agreement."id", made."type", made."created_at" DESC, made."id"
) found
WHERE entry."id" = found."id";

-- A receipt wrote its entries before itself: they belong to the first one recorded after them.
UPDATE "InstallmentAdjustment" entry
SET "role" = found."role", "payment_allocation_id" = found."allocation_id"
FROM (
  SELECT DISTINCT ON (made."id")
    made."id",
    allocation."id" AS "allocation_id",
    payment."date" AS "date",
    known."role"::"InstallmentAdjustmentRole" AS "role"
  FROM "InstallmentAdjustment" made
  JOIN (VALUES
    ('INTEREST', false, 'Juros contratuais', 'RECEIPT_INTEREST'),
    ('DISCOUNT', false, 'Pontualidade contratual', 'RECEIPT_PUNCTUALITY'),
    ('DISCOUNT', false, 'Desconto de pontualidade concedido fora do prazo', 'RECEIPT_PUNCTUALITY'),
    ('LATE_FEE', true, 'Multa informada no recebimento', 'RECEIPT_LATE_FEE'),
    ('INTEREST', true, 'Juros informados no recebimento', 'RECEIPT_TYPED_INTEREST'),
    ('CORRECTION', true, 'Juros contratuais substituídos pelos juros informados', 'RECEIPT_REPLACED_INTEREST'),
    ('CORRECTION', true, 'Juros contratuais dispensados no recebimento', 'RECEIPT_REPLACED_INTEREST'),
    ('CORRECTION', true, 'Encargos perdoados com o desconto de pontualidade', 'RECEIPT_FORGIVENESS'),
    ('CORRECTION', true, 'Encargos perdoados no recebimento', 'RECEIPT_FORGIVENESS')
  ) AS known("type", "charge_only", "reason", "role")
    ON known."type" = made."type"::text
   AND known."charge_only" = made."charge_only"
   AND known."reason" = made."reason"
  JOIN "PaymentAllocation" allocation ON allocation."installment_id" = made."installment_id"
  JOIN "PaymentEntry" payment
    ON payment."id" = allocation."payment_entry_id" AND payment."created_at" >= made."created_at"
  WHERE made."role" IS NULL
  ORDER BY made."id", payment."created_at", allocation."id"
) found
WHERE entry."id" = found."id"
  -- A discount completed out of order carries the date of a later receipt.
  AND (entry."effective_date" = found."date" OR found."role" = 'RECEIPT_PUNCTUALITY');

UPDATE "PaymentAllocation" allocation
SET "grants_punctuality" = true
FROM "InstallmentAdjustment" entry
WHERE entry."payment_allocation_id" = allocation."id"
  AND entry."role" = 'RECEIPT_PUNCTUALITY'
  AND entry."reason" = 'Desconto de pontualidade concedido fora do prazo';

UPDATE "InstallmentAdjustment"
SET "role" = (CASE "reason"
    WHEN 'Juros estornados por pagamento com data anterior' THEN 'BACKDATED_INTEREST'
    ELSE 'BACKDATED_FORGIVENESS' END)::"InstallmentAdjustmentRole"
WHERE "role" IS NULL AND "type" = 'CORRECTION' AND "charge_only"
  AND "reason" IN (
    'Juros estornados por pagamento com data anterior',
    'Perdão de encargos ajustado por pagamento com data anterior'
  );

ALTER TABLE "InstallmentAdjustment" ADD CONSTRAINT "InstallmentAdjustment_payment_allocation_id_fkey"
  FOREIGN KEY ("payment_allocation_id") REFERENCES "PaymentAllocation"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE "InstallmentAdjustment" ADD CONSTRAINT "InstallmentAdjustment_agreement_id_fkey"
  FOREIGN KEY ("agreement_id") REFERENCES "InstallmentAgreement"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
