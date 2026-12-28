-- A contract agreed by the total of the course, and not by the month. Only a new column with a
-- default, so the previous version keeps working and every contract on record stays monthly.
SET LOCAL lock_timeout = '5s';

-- AlterTable
ALTER TABLE "Contract" ADD COLUMN "priced_by_total" BOOLEAN NOT NULL DEFAULT false;
