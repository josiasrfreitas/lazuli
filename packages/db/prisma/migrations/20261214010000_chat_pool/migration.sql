ALTER TABLE "ChatSettings"
  ADD COLUMN "monthly_pool_usd" DECIMAL(12,2) NOT NULL DEFAULT 100,
  ADD COLUMN "override_month" TEXT DEFAULT '2026-12',
  ADD COLUMN "override_pool_usd" DECIMAL(12,2) DEFAULT 75,
  ALTER COLUMN "plans" SET DEFAULT '[{"key":"luna","label":"Luna","modelId":"gpt-6-luna"},{"key":"sol","label":"Sol","modelId":"gpt-6.2-sol"}]';

UPDATE "ChatSettings" SET plans = (
  SELECT jsonb_agg(plan - 'windowLimitTokens' - 'weeklyLimitTokens' ORDER BY position)
  FROM jsonb_array_elements(plans) WITH ORDINALITY AS entries(plan, position)
) WHERE jsonb_typeof(plans) = 'array' AND plans <> '[]';

ALTER TABLE "ChatUsage" DROP COLUMN "window_started_at";
