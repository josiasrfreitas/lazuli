-- Matrícula: one agreed period of the student, with at most one contract and a sequence of classes.
-- Only new tables and optional columns, so the previous version keeps working with them empty.
SET LOCAL lock_timeout = '5s';

-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "fixed_discount_cents" INTEGER,
ADD COLUMN     "registration_id" UUID;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "registration_id" UUID;

-- AlterTable
ALTER TABLE "Installment" ADD COLUMN     "description" TEXT,
ADD COLUMN     "recorded_late" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "registrations" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,
    "student_id" UUID NOT NULL,
    "starts_on" DATE,
    "ends_on" DATE,
    "ended_on" DATE,
    "risk" BOOLEAN NOT NULL DEFAULT false,
    "renewed_from_id" UUID,
    "backfill_run_id" UUID,
    "backfill_reason" TEXT,
    "created_by_id" UUID,
    "updated_by_id" UUID,

    CONSTRAINT "registrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "registration_enrollments" (
    "registration_id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "backfill_run_id" UUID,
    "backfill_reason" TEXT,

    CONSTRAINT "registration_enrollments_pkey" PRIMARY KEY ("registration_id","enrollment_id")
);

-- CreateIndex
CREATE INDEX "registrations_student_id_idx" ON "registrations"("student_id");

-- CreateIndex
CREATE INDEX "registrations_renewed_from_id_idx" ON "registrations"("renewed_from_id");

-- CreateIndex
CREATE INDEX "registrations_created_by_id_idx" ON "registrations"("created_by_id");

-- CreateIndex
CREATE INDEX "registrations_updated_by_id_idx" ON "registrations"("updated_by_id");

-- CreateIndex
CREATE INDEX "registration_enrollments_enrollment_id_idx" ON "registration_enrollments"("enrollment_id");

-- CreateIndex
CREATE UNIQUE INDEX "Contract_registration_id_key" ON "Contract"("registration_id");

-- CreateIndex
CREATE INDEX "Order_registration_id_idx" ON "Order"("registration_id");

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_registration_id_fkey" FOREIGN KEY ("registration_id") REFERENCES "registrations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_renewed_from_id_fkey" FOREIGN KEY ("renewed_from_id") REFERENCES "registrations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registration_enrollments" ADD CONSTRAINT "registration_enrollments_registration_id_fkey" FOREIGN KEY ("registration_id") REFERENCES "registrations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registration_enrollments" ADD CONSTRAINT "registration_enrollments_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "Enrollment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_registration_id_fkey" FOREIGN KEY ("registration_id") REFERENCES "registrations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
