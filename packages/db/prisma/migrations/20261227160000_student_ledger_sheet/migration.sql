-- An enrollment written whole by the finance page, so undoing and redoing it are one change.
SET LOCAL lock_timeout = '5s';

-- AlterTable
ALTER TABLE "student_ledger_changes" ADD COLUMN     "sheet" JSONB;
