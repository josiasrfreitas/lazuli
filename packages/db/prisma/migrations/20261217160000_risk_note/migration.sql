-- AlterTable
ALTER TABLE "SemesterPlacementEvent" ADD COLUMN     "noteId" UUID,
ADD COLUMN     "noteVersion" INTEGER;

-- AddForeignKey
ALTER TABLE "SemesterPlacementEvent" ADD CONSTRAINT "SemesterPlacementEvent_noteId_noteVersion_fkey" FOREIGN KEY ("noteId", "noteVersion") REFERENCES "NoteRevision"("noteId", "version") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SemesterPlacementEvent" ADD CONSTRAINT risk_note_pair CHECK (("noteId" IS NULL AND "noteVersion" IS NULL) OR (kind = $tag$RISK$tag$ AND "noteId" IS NOT NULL AND "noteVersion" IS NOT NULL));
