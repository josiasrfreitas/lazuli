-- The short name staff give a one-off discount, shown in the list of charges. Only a new nullable
-- column, so the previous version keeps working and every entry on record stays without a title.
SET LOCAL lock_timeout = '5s';

-- AlterTable
ALTER TABLE "InstallmentAdjustment" ADD COLUMN "title" TEXT;
