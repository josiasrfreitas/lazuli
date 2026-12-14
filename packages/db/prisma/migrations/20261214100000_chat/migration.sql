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
    "message_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "tool_name" TEXT NOT NULL,
    "input" JSONB NOT NULL,
    "data_class" TEXT,
    "outcome" "ChatToolCallOutcome" NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "ChatToolCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatUsage" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "staff_user_id" UUID NOT NULL,
    "model_id" TEXT NOT NULL,
    "input_tokens" INTEGER NOT NULL,
    "output_tokens" INTEGER NOT NULL,
    "cached_input_tokens" INTEGER,
    "reasoning_tokens" INTEGER,
    "model_requests" INTEGER NOT NULL,
    "duration_ms" INTEGER NOT NULL,
    "finish_reason" TEXT NOT NULL,
    "client_disconnected" BOOLEAN NOT NULL DEFAULT false,
    "cached_input_usd_per_million" DECIMAL(12,6),
    "input_usd_per_million" DECIMAL(12,6),
    "message_id" UUID NOT NULL,
    "output_usd_per_million" DECIMAL(12,6),
    "session_id" UUID NOT NULL,
    "service_tier" TEXT,
    "status" TEXT NOT NULL DEFAULT 'finished',
    "reserved_usd" DECIMAL(12,9) NOT NULL DEFAULT 0,
    "shared_traffic" BOOLEAN NOT NULL DEFAULT false,
    "cache_write_tokens" INTEGER,

    CONSTRAINT "ChatUsage_status_check" CHECK ("status" IN ('running', 'finished', 'failed', 'disconnected')),
    CONSTRAINT "ChatUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatSettings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "allowed_roles" "UserRole"[] DEFAULT ARRAY['SYSTEM_ADMIN', 'ADMIN']::"UserRole"[],
    "allowed_user_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "updated_at" TIMESTAMPTZ NOT NULL,
    "updated_by_id" UUID,
    "share_traffic" BOOLEAN NOT NULL DEFAULT false,
    "complimentary_larger_daily_tokens" INTEGER NOT NULL DEFAULT 250000,
    "complimentary_smaller_daily_tokens" INTEGER NOT NULL DEFAULT 2500000,
    "monthly_pool_usd" DECIMAL(12,2) NOT NULL DEFAULT 100,
    "override_month" TEXT,
    "override_pool_usd" DECIMAL(12,2),
    "offered_model_ids" TEXT[] NOT NULL DEFAULT ARRAY['gpt-6-luna', 'gpt-6.2-sol']::TEXT[],
    "default_model_id" TEXT NOT NULL DEFAULT 'gpt-6-luna',

    CONSTRAINT "chat_default_offered" CHECK ("default_model_id" = ANY("offered_model_ids")),
    CONSTRAINT "ChatSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ChatSession_staff_user_id_last_active_at_idx" ON "ChatSession"("staff_user_id", "last_active_at");

-- CreateIndex
CREATE UNIQUE INDEX "ChatMessage_session_id_position_key" ON "ChatMessage"("session_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "ChatToolCall_message_id_position_key" ON "ChatToolCall"("message_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "ChatUsage_message_id_key" ON "ChatUsage"("message_id");

-- CreateIndex
CREATE INDEX "ChatUsage_staff_user_id_created_at_idx" ON "ChatUsage"("staff_user_id", "created_at");

-- CreateIndex
CREATE INDEX "ChatUsage_created_at_idx" ON "ChatUsage"("created_at");

-- CreateIndex
CREATE INDEX "ChatUsage_session_id_idx" ON "ChatUsage"("session_id");

-- CreateIndex
CREATE INDEX "ChatSettings_updated_by_id_idx" ON "ChatSettings"("updated_by_id");

-- AddForeignKey
ALTER TABLE "ChatSession" ADD CONSTRAINT "ChatSession_staff_user_id_fkey" FOREIGN KEY ("staff_user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "ChatSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatToolCall" ADD CONSTRAINT "ChatToolCall_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "ChatMessage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatUsage" ADD CONSTRAINT "ChatUsage_staff_user_id_fkey" FOREIGN KEY ("staff_user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatUsage" ADD CONSTRAINT "ChatUsage_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "ChatSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatUsage" ADD CONSTRAINT "ChatUsage_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "ChatMessage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatSettings" ADD CONSTRAINT "ChatSettings_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
