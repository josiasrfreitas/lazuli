-- The card fee on books, kept beside the receipt. "amount_cents" stays nominal: balances,
-- allocations and interest never read these columns.
CREATE TYPE "CardFeeBearer" AS ENUM ('STUDENT', 'SCHOOL');

ALTER TABLE "PaymentEntry"
  ADD COLUMN "card_fee_pct" DECIMAL(7,4),
  ADD COLUMN "card_fee_cents" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "card_fee_bearer" "CardFeeBearer",
  ADD CONSTRAINT "PaymentEntry_card_fee_check" CHECK (
    ("card_fee_pct" IS NULL) = ("card_fee_bearer" IS NULL)
    AND "card_fee_cents" >= 0
    AND ("card_fee_pct" IS NOT NULL OR "card_fee_cents" = 0)
    AND ("card_fee_pct" IS NULL OR ("card_fee_pct" >= 0 AND "card_fee_pct" < 100))
  );
