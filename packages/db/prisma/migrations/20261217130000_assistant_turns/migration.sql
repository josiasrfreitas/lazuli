-- CreateEnum
CREATE TYPE "ChatVersion" AS ENUM ('CURRENT', 'LAPIS');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "chat_version" "ChatVersion" NOT NULL DEFAULT 'CURRENT';

-- AlterTable
ALTER TABLE "ChatSession" ADD COLUMN     "version" "ChatVersion" NOT NULL DEFAULT 'CURRENT';

-- CreateTable
CREATE TABLE "AssistantTurn" (
    "session_id" UUID NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "AssistantTurn_pkey" PRIMARY KEY ("session_id","ordinal")
);

-- CreateIndex
CREATE INDEX "AssistantTurn_expires_at_idx" ON "AssistantTurn"("expires_at");

-- AddForeignKey
ALTER TABLE "AssistantTurn" ADD CONSTRAINT "AssistantTurn_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "ChatSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Per-row backstop. The application also limits the entire conversation to 8 MiB.
ALTER TABLE "AssistantTurn" ADD CONSTRAINT "AssistantTurn_ordinal_check" CHECK ("ordinal" >= 0);
ALTER TABLE "AssistantTurn" ADD CONSTRAINT "AssistantTurn_payload_check" CHECK (octet_length("payload"::text) <= 8388608);
