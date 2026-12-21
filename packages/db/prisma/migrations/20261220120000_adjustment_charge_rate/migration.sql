-- Interest typed at payment registration keeps the rate it stood for, next to its amount.
ALTER TABLE "InstallmentAdjustment" ADD COLUMN "rate_pct" DECIMAL(9,4),
ADD COLUMN "rate_monthly_pct" DECIMAL(9,4),
ADD COLUMN "rate_basis_cents" INTEGER,
ADD COLUMN "overdue_days" INTEGER;
