-- What ending an enrollment did outside the charges, so that undoing it brings everything back.
-- Only a new optional column: the previous version keeps working without it.
SET LOCAL lock_timeout = '5s';
ALTER TABLE "student_ledger_changes" ADD COLUMN "closing" JSONB;
