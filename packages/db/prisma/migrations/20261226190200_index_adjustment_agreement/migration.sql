-- Alone in its file: CONCURRENTLY does not run inside a transaction, and does not block writes.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "InstallmentAdjustment_agreement_id_idx" ON "InstallmentAdjustment"("agreement_id");
