-- Chat plans: a named level of service pairing a model with the 5-hour and weekly token limits.
-- The list lives in one JSONB column, validated by the API, so a third plan needs no migration.
ALTER TABLE "ChatSettings"
ADD COLUMN "plans" JSONB NOT NULL DEFAULT '[{"key":"luna","label":"Luna","modelId":"gpt-6-luna","windowLimitTokens":100000,"weeklyLimitTokens":1000000},{"key":"sol","label":"Sol","modelId":"gpt-6.2-sol","windowLimitTokens":100000,"weeklyLimitTokens":1000000}]',
ADD COLUMN "active_plan_key" TEXT NOT NULL DEFAULT 'luna';

-- A saved setting keeps its limits: they move to the Luna plan, whose model was the default.
UPDATE "ChatSettings"
SET "plans" = jsonb_set(
  jsonb_set("plans", '{0,windowLimitTokens}', to_jsonb("window_limit_tokens")),
  '{0,weeklyLimitTokens}',
  to_jsonb("weekly_limit_tokens")
);

ALTER TABLE "ChatSettings" DROP COLUMN "window_limit_tokens",
DROP COLUMN "weekly_limit_tokens";

-- The plan in force for each run, so usage can be compared by plan; null before plans existed.
ALTER TABLE "ChatUsage" ADD COLUMN "plan_key" TEXT;
