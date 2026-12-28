-- One save of the student's finance page. Only new tables, values and optional columns: with none
-- of them used, the previous version keeps working.
SET LOCAL lock_timeout = '5s';

-- AlterEnum
ALTER TYPE "InstallmentAdjustmentRole" ADD VALUE 'RECEIPT_WRITE_OFF';
ALTER TYPE "InstallmentAdjustmentRole" ADD VALUE 'FIXED_DISCOUNT';

-- AlterTable
ALTER TABLE "PaymentEntry" ADD COLUMN     "group_id" UUID;

-- AlterTable
ALTER TABLE "PaymentAllocation" ADD COLUMN     "credit_from_id" UUID,
ADD COLUMN     "receipt_id" UUID;

-- AlterTable
ALTER TABLE "Installment" ADD COLUMN     "excess_of_id" UUID;

-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "agreed_history" JSONB;

-- CreateTable
CREATE TABLE "student_ledger_changes" (
    "id" UUID NOT NULL,
    "position" SERIAL NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL,
    "student_id" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "undone" BOOLEAN NOT NULL DEFAULT false,
    "enrollments" JSONB NOT NULL,
    "charges" JSONB NOT NULL,
    "others" JSONB NOT NULL,
    "status_before" "StudentStatus",
    "status_after" "StudentStatus",
    "actor_id" UUID NOT NULL,

    CONSTRAINT "student_ledger_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_ledger_commands" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL,
    "student_id" UUID NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "change_ids" UUID[],
    "actor_id" UUID NOT NULL,

    CONSTRAINT "student_ledger_commands_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "student_ledger_changes_student_id_idx" ON "student_ledger_changes"("student_id");

-- CreateIndex
CREATE INDEX "student_ledger_changes_actor_id_idx" ON "student_ledger_changes"("actor_id");

-- CreateIndex
CREATE INDEX "student_ledger_commands_student_id_idx" ON "student_ledger_commands"("student_id");

-- CreateIndex
CREATE INDEX "student_ledger_commands_actor_id_idx" ON "student_ledger_commands"("actor_id");

-- CreateIndex
CREATE INDEX "PaymentEntry_group_id_idx" ON "PaymentEntry"("group_id");

-- CreateIndex
CREATE INDEX "PaymentAllocation_credit_from_id_idx" ON "PaymentAllocation"("credit_from_id");

-- CreateIndex
CREATE INDEX "PaymentAllocation_receipt_id_idx" ON "PaymentAllocation"("receipt_id");

-- CreateIndex
CREATE INDEX "Installment_excess_of_id_idx" ON "Installment"("excess_of_id");

-- AddForeignKey
ALTER TABLE "PaymentEntry" ADD CONSTRAINT "PaymentEntry_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "PaymentEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_credit_from_id_fkey" FOREIGN KEY ("credit_from_id") REFERENCES "Installment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Installment" ADD CONSTRAINT "Installment_excess_of_id_fkey" FOREIGN KEY ("excess_of_id") REFERENCES "Installment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_ledger_changes" ADD CONSTRAINT "student_ledger_changes_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_ledger_changes" ADD CONSTRAINT "student_ledger_changes_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_ledger_commands" ADD CONSTRAINT "student_ledger_commands_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_ledger_commands" ADD CONSTRAINT "student_ledger_commands_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- For a receipt whose payment method nobody wrote down. Never offered in a list.
INSERT INTO "payment_methods" ("id", "code", "name", "active", "sort_order", "updated_at")
VALUES (gen_random_uuid(), 'NOT_INFORMED', 'Não informada', false, 99, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;
