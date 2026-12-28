-- AlterTable
ALTER TABLE "FinanceSettings" ADD COLUMN     "fixed_late_fee_cents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "fixed_late_fee_cents" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "FinanceSettings" ADD CONSTRAINT "FinanceSettings_fixed_late_fee_check" CHECK ("fixed_late_fee_cents" >= 0);
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_fixed_late_fee_check" CHECK ("fixed_late_fee_cents" >= 0);
