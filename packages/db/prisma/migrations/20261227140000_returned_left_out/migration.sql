-- Money given back before a wrong due date was corrected: the charge is as if it never came in.
SET LOCAL lock_timeout = '5s';
ALTER TABLE "payment_reversal_allocations" ADD COLUMN "left_out" BOOLEAN NOT NULL DEFAULT false;
