-- Entries made by a receipt or a negotiation point to it instead of being found by their text.
-- Light on purpose, since the previous version keeps writing: no row is read or rewritten here.
-- Existing rows are linked by infra/deploy/link-adjustments.mjs, after the switch.
SET LOCAL lock_timeout = '5s';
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
ALTER TABLE "InstallmentAdjustment" ADD CONSTRAINT "InstallmentAdjustment_payment_allocation_id_fkey"
  FOREIGN KEY ("payment_allocation_id") REFERENCES "PaymentAllocation"("id") ON DELETE SET NULL ON UPDATE NO ACTION NOT VALID;
ALTER TABLE "InstallmentAdjustment" ADD CONSTRAINT "InstallmentAdjustment_agreement_id_fkey"
  FOREIGN KEY ("agreement_id") REFERENCES "InstallmentAgreement"("id") ON DELETE SET NULL ON UPDATE NO ACTION NOT VALID;
