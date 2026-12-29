-- Why the one-off discount of a change was given, as it was typed, so nobody has to take it out of
-- the sentence of the history. Only a new nullable column: the previous version keeps working.
SET LOCAL lock_timeout = '5s';

-- AlterTable
ALTER TABLE "student_ledger_changes" ADD COLUMN "discount_reason" TEXT;
