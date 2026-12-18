-- AlterTable
ALTER TABLE "SemesterPlacement" ADD COLUMN     "confirmedAt" TIMESTAMPTZ,
ADD COLUMN     "confirmedById" UUID,
ADD COLUMN     "exitInformedBy" TEXT,
ADD COLUMN     "exitLastDay" DATE,
ADD COLUMN     "exitPending" TEXT,
ADD COLUMN     "exitSigned" BOOLEAN,
ADD COLUMN     "finishingDecision" TEXT;

-- CreateTable
CREATE TABLE "CentralCheck" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,
    "semesterId" UUID NOT NULL,
    "recordedById" UUID NOT NULL,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "CentralCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentralSettings" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,
    "semesterId" UUID NOT NULL,
    "recordedById" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "criteria" JSONB NOT NULL,

    CONSTRAINT "CentralSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CentralCheck_semesterId_created_at_idx" ON "CentralCheck"("semesterId", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "CentralSettings_semesterId_key" ON "CentralSettings"("semesterId");

-- AddForeignKey
ALTER TABLE "SemesterPlacement" ADD CONSTRAINT "SemesterPlacement_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentralCheck" ADD CONSTRAINT "CentralCheck_semesterId_fkey" FOREIGN KEY ("semesterId") REFERENCES "Semester"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentralCheck" ADD CONSTRAINT "CentralCheck_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentralSettings" ADD CONSTRAINT "CentralSettings_semesterId_fkey" FOREIGN KEY ("semesterId") REFERENCES "Semester"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentralSettings" ADD CONSTRAINT "CentralSettings_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SemesterPlacement" ADD CONSTRAINT confirmation_author CHECK (("confirmedAt" IS NULL) = ("confirmedById" IS NULL));
