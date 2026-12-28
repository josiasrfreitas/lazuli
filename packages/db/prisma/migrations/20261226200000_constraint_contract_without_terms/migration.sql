-- A contract may be registered without an on-time discount, interest or cancellation fee, and be
-- renewed that way. NULL says there is no such term; it is not zero.
ALTER TABLE "Contract" DROP CONSTRAINT "Contract_creation_payload_check";
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_creation_payload_check" CHECK (
  "command_id" IS NULL OR (
    "command_fingerprint" IS NOT NULL AND "agreed_on" IS NOT NULL AND
    "starts_on" IS NOT NULL AND "duration_months" > 0 AND "ends_on" IS NOT NULL AND
    ("monthly_amount_cents" > 0 OR ("monthly_amount_cents" = 0 AND "scholarship_pct" = 100)) AND
    "tuition_ceiling_cents" > 0 AND "maximum_discount_pct" IS NOT NULL
  )
);
