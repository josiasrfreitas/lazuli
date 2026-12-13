ALTER TABLE "ChatSettings"
  ADD COLUMN "offered_model_ids" TEXT[] NOT NULL DEFAULT ARRAY['gpt-6-luna','gpt-6.2-sol'],
  ADD COLUMN "default_model_id" TEXT NOT NULL DEFAULT 'gpt-6-luna';

UPDATE "ChatSettings" SET
  offered_model_ids = ARRAY(
    SELECT item->>'modelId'
    FROM jsonb_array_elements(plans) WITH ORDINALITY AS entries(item, position)
    GROUP BY item->>'modelId' ORDER BY min(position)
  ),
  default_model_id = COALESCE(
    (SELECT item->>'modelId' FROM jsonb_array_elements(plans) item WHERE item->>'key' = active_plan_key LIMIT 1),
    plans->0->>'modelId'
  )
WHERE jsonb_typeof(plans) = 'array' AND plans <> '[]';

ALTER TABLE "ChatSettings" DROP COLUMN plans, DROP COLUMN active_plan_key,
  ADD CONSTRAINT "chat_default_offered" CHECK (default_model_id = ANY(offered_model_ids));
ALTER TABLE "ChatUsage" DROP COLUMN plan_key;
