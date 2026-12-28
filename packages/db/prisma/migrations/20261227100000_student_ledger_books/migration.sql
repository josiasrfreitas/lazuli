-- Books sold by a save of the finance page, so undoing it takes them back even without a charge.
SET LOCAL lock_timeout = '5s';

-- AlterTable
ALTER TABLE "student_ledger_changes" ADD COLUMN     "books" JSONB NOT NULL DEFAULT '[]';
