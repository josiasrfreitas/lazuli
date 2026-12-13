-- CreateEnum
CREATE TYPE "ChatClient" AS ENUM ('APP');

-- CreateEnum
CREATE TYPE "ChatMessageRole" AS ENUM ('USER', 'ASSISTANT');

-- CreateEnum
CREATE TYPE "ChatToolCallOutcome" AS ENUM ('OK', 'DENIED', 'ERROR');

-- CreateTable
CREATE TABLE "ChatSession" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "staff_user_id" UUID NOT NULL,
    "role" "UserRole" NOT NULL,
    "simulated_profile" TEXT,
    "client" "ChatClient" NOT NULL DEFAULT 'APP',
    "last_active_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "title" TEXT,

    CONSTRAINT "ChatSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatMessage" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "session_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "role" "ChatMessageRole" NOT NULL,
    "text" TEXT NOT NULL,

    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatToolCall" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "message_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "tool_name" TEXT NOT NULL,
    "input" JSONB NOT NULL,
    "data_class" TEXT,
    "outcome" "ChatToolCallOutcome" NOT NULL,

    CONSTRAINT "ChatToolCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatSettings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "allowed_roles" "UserRole"[] DEFAULT ARRAY['SYSTEM_ADMIN', 'ADMIN']::"UserRole"[],
    "allowed_user_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "window_limit_tokens" INTEGER NOT NULL DEFAULT 100000,
    "weekly_limit_tokens" INTEGER NOT NULL DEFAULT 1000000,
    "complimentary_larger_daily_tokens" INTEGER NOT NULL DEFAULT 250000,
    "complimentary_smaller_daily_tokens" INTEGER NOT NULL DEFAULT 2500000,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "updated_by_id" UUID,

    CONSTRAINT "ChatSettings_pkey" PRIMARY KEY ("id")
);

-- AlterTable: new usage columns start nullable so existing rows can be carried over.
ALTER TABLE "ChatUsage"
ADD COLUMN     "cached_input_usd_per_million" DECIMAL(12,6),
ADD COLUMN     "input_usd_per_million" DECIMAL(12,6),
ADD COLUMN     "message_id" UUID,
ADD COLUMN     "output_usd_per_million" DECIMAL(12,6),
ADD COLUMN     "service_tier" TEXT,
ADD COLUMN     "session_id" UUID,
ADD COLUMN     "window_started_at" TIMESTAMPTZ;

-- Carry over the existing usage rows (development data only so far). Each row becomes its own
-- session with the question as the user message and an assistant message whose text was never
-- recorded (empty). Tool calls keep their name, input and refusal; calls without a recorded
-- refusal are taken as OK, since errors were not recorded. The unit prices are the ones in the
-- price table when this migration was written; a model outside it stays unpriced. Each row opens
-- its own 5-hour window at its creation time.
DO $$
DECLARE
  usage_row RECORD;
  new_session UUID;
  assistant_message UUID;
BEGIN
  FOR usage_row IN SELECT * FROM "ChatUsage" ORDER BY "created_at" LOOP
    INSERT INTO "ChatSession" ("staff_user_id", "role", "created_at", "updated_at", "last_active_at")
    VALUES (usage_row."staff_user_id", usage_row."role", usage_row."created_at", usage_row."created_at", usage_row."created_at")
    RETURNING "id" INTO new_session;

    INSERT INTO "ChatMessage" ("session_id", "position", "role", "text", "created_at", "updated_at")
    VALUES (new_session, 0, 'USER', usage_row."question", usage_row."created_at", usage_row."created_at");

    INSERT INTO "ChatMessage" ("session_id", "position", "role", "text", "created_at", "updated_at")
    VALUES (new_session, 1, 'ASSISTANT', '', usage_row."created_at", usage_row."created_at")
    RETURNING "id" INTO assistant_message;

    INSERT INTO "ChatToolCall" ("message_id", "position", "tool_name", "input", "data_class", "outcome", "created_at")
    SELECT assistant_message, (call.ordinality - 1)::INTEGER, call.value->>'toolName', COALESCE(call.value->'input', '{}'::JSONB),
      call.value->>'dataClass',
      CASE WHEN call.value->>'outcome' = 'denied' THEN 'DENIED'::"ChatToolCallOutcome" ELSE 'OK'::"ChatToolCallOutcome" END,
      usage_row."created_at"
    FROM jsonb_array_elements(usage_row."tool_calls") WITH ORDINALITY AS call(value, ordinality);

    UPDATE "ChatUsage" SET
      "session_id" = new_session,
      "message_id" = assistant_message,
      "window_started_at" = usage_row."created_at",
      "input_usd_per_million" = CASE usage_row."model_id" WHEN 'gpt-6-luna' THEN 0.1 WHEN 'gpt-6.1-terra' THEN 1 WHEN 'gpt-6.2-sol' THEN 2 END,
      "cached_input_usd_per_million" = CASE usage_row."model_id" WHEN 'gpt-6-luna' THEN 0.01 WHEN 'gpt-6.1-terra' THEN 0.05 WHEN 'gpt-6.2-sol' THEN 0.1 END,
      "output_usd_per_million" = CASE usage_row."model_id" WHEN 'gpt-6-luna' THEN 0.5 WHEN 'gpt-6.1-terra' THEN 5 WHEN 'gpt-6.2-sol' THEN 10 END
    WHERE "id" = usage_row."id";
  END LOOP;
END $$;

-- The question, role and tool calls now live on the session and its messages.
ALTER TABLE "ChatUsage" DROP COLUMN "question",
DROP COLUMN "role",
DROP COLUMN "tool_calls",
ALTER COLUMN "message_id" SET NOT NULL,
ALTER COLUMN "session_id" SET NOT NULL,
ALTER COLUMN "window_started_at" SET NOT NULL;

-- CreateIndex
CREATE INDEX "ChatSession_staff_user_id_last_active_at_idx" ON "ChatSession"("staff_user_id", "last_active_at");

-- CreateIndex
CREATE UNIQUE INDEX "ChatMessage_session_id_position_key" ON "ChatMessage"("session_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "ChatToolCall_message_id_position_key" ON "ChatToolCall"("message_id", "position");

-- CreateIndex
CREATE INDEX "ChatSettings_updated_by_id_idx" ON "ChatSettings"("updated_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "ChatUsage_message_id_key" ON "ChatUsage"("message_id");

-- CreateIndex
CREATE INDEX "ChatUsage_session_id_idx" ON "ChatUsage"("session_id");

-- AddForeignKey
ALTER TABLE "ChatSession" ADD CONSTRAINT "ChatSession_staff_user_id_fkey" FOREIGN KEY ("staff_user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "ChatSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatToolCall" ADD CONSTRAINT "ChatToolCall_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "ChatMessage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatUsage" ADD CONSTRAINT "ChatUsage_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "ChatSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatUsage" ADD CONSTRAINT "ChatUsage_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "ChatMessage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatSettings" ADD CONSTRAINT "ChatSettings_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
