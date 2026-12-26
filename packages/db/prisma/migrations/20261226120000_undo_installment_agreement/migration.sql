-- An undone agreement stays in the history: who undid it, when and why.
ALTER TABLE "InstallmentAgreement"
  ADD COLUMN "deleted_at" TIMESTAMPTZ,
  ADD COLUMN "undone_by_id" UUID,
  ADD COLUMN "undone_by_name" TEXT,
  ADD COLUMN "undo_reason" TEXT;

ALTER TABLE "InstallmentAgreement" ADD CONSTRAINT "InstallmentAgreement_undone_by_id_fkey"
  FOREIGN KEY ("undone_by_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "InstallmentAgreement" ADD CONSTRAINT "InstallmentAgreement_undo_check" CHECK (
  ("deleted_at" IS NULL AND "undone_by_id" IS NULL AND "undone_by_name" IS NULL AND "undo_reason" IS NULL)
  OR ("deleted_at" IS NOT NULL AND "undone_by_id" IS NOT NULL AND "undone_by_name" IS NOT NULL AND "undo_reason" IS NOT NULL)
);
