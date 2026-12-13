-- CreateTable
CREATE TABLE "ChatUsage" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "staff_user_id" UUID NOT NULL,
    "role" "UserRole" NOT NULL,
    "model_id" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "input_tokens" INTEGER NOT NULL,
    "output_tokens" INTEGER NOT NULL,
    "cached_input_tokens" INTEGER,
    "reasoning_tokens" INTEGER,
    "model_requests" INTEGER NOT NULL,
    "tool_calls" JSONB NOT NULL,
    "duration_ms" INTEGER NOT NULL,
    "finish_reason" TEXT NOT NULL,
    "client_disconnected" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ChatUsage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ChatUsage_staff_user_id_created_at_idx" ON "ChatUsage"("staff_user_id", "created_at");

-- CreateIndex
CREATE INDEX "ChatUsage_created_at_idx" ON "ChatUsage"("created_at");

-- AddForeignKey
ALTER TABLE "ChatUsage" ADD CONSTRAINT "ChatUsage_staff_user_id_fkey" FOREIGN KEY ("staff_user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
