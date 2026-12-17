-- AlterTable
ALTER TABLE "Note" ADD COLUMN     "importedFor" UUID,
ADD COLUMN     "profileSlot" BOOLEAN;

-- CreateIndex
CREATE UNIQUE INDEX "Note_importedFor_key" ON "Note"("importedFor");

-- CreateIndex
CREATE UNIQUE INDEX "Note_studentId_profileSlot_key" ON "Note"("studentId", "profileSlot");

ALTER TABLE "Note" ADD CONSTRAINT legacy_owner CHECK (("importedFor" IS NULL OR ("studentId" IS NOT NULL AND "importedFor" = "studentId")) AND ("profileSlot" IS NULL OR ("profileSlot" AND "studentId" IS NOT NULL AND subject = $tag$GENERAL$tag$ AND deleted_at IS NULL)));
