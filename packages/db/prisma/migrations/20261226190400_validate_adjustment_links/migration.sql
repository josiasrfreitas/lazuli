-- Reads the table without blocking writes.
ALTER TABLE "InstallmentAdjustment" VALIDATE CONSTRAINT "InstallmentAdjustment_payment_allocation_id_fkey";
ALTER TABLE "InstallmentAdjustment" VALIDATE CONSTRAINT "InstallmentAdjustment_agreement_id_fkey";
