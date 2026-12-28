-- What staff chose on a receipt, kept even when it had no effect yet.
SET LOCAL lock_timeout = '5s';
ALTER TABLE "PaymentAllocation"
  ADD COLUMN "replaces_interest" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "forgives_charges" BOOLEAN NOT NULL DEFAULT false;
