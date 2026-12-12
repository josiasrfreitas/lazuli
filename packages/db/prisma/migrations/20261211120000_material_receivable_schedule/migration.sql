ALTER TABLE "Installment"
  ADD COLUMN "planned_method" TEXT REFERENCES "payment_methods"("code"),
  ADD COLUMN "planned_external_installments" INTEGER CHECK ("planned_external_installments" > 0),
  ADD COLUMN "planned_card_fee_pct" DECIMAL(7,4),
  ADD COLUMN "planned_card_fee_cents" INTEGER CHECK ("planned_card_fee_cents" >= 0);
