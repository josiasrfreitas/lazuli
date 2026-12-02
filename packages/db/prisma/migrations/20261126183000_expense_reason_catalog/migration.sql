-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "reasonId" UUID;

-- CreateTable
CREATE TABLE "ExpenseReason" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "name" TEXT NOT NULL,
    "normalized_name" TEXT NOT NULL,

    CONSTRAINT "ExpenseReason_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_reasonId_fkey" FOREIGN KEY ("reasonId") REFERENCES "ExpenseReason"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Keep archived reasons readable while reserving each active name only once.
CREATE UNIQUE INDEX "ExpenseReason_active_normalized_name_key"
    ON "ExpenseReason" ("normalized_name") WHERE "deleted_at" IS NULL;
