-- Alone in its file: CONCURRENTLY does not run inside a transaction, and does not block writes.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "InstallmentAdjustment_payment_allocation_id_idx" ON "InstallmentAdjustment"("payment_allocation_id");
