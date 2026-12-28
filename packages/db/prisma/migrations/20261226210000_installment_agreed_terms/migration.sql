-- Interest, punctuality and late fee an installment keeps when its contract changes them.
-- NULL follows the contract. Only an optional column, so nothing is rewritten.
SET LOCAL lock_timeout = '5s';
ALTER TABLE "Installment" ADD COLUMN "agreed_terms" JSONB;
