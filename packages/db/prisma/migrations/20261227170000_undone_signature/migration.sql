SET LOCAL lock_timeout = '5s';
-- The signature that was undone, with the plan it had: the same one recorded again is not a new one.
ALTER TABLE "Contract" ADD COLUMN "undone_signature" JSONB;
