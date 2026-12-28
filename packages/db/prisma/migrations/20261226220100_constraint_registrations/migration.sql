-- An order of a contract belongs to the contract's registration, never to another one.
SET LOCAL lock_timeout = '5s';
ALTER TABLE "Order" ADD CONSTRAINT "Order_registration_without_contract_check"
  CHECK ("registration_id" IS NULL OR "contract_id" IS NULL);
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_period_check"
  CHECK ("ends_on" IS NULL OR "starts_on" IS NULL OR "ends_on" >= "starts_on");
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_fixed_discount_check"
  CHECK ("fixed_discount_cents" IS NULL OR "fixed_discount_cents" >= 0);
