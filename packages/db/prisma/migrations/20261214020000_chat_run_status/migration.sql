ALTER TABLE "ChatUsage" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'finished'
  CHECK ("status" IN ('running', 'finished', 'failed', 'disconnected'));

UPDATE "ChatUsage" SET "status" = CASE
  WHEN "finish_reason" IN ('error', 'aborted') THEN 'failed'
  ELSE 'disconnected'
END WHERE "client_disconnected" OR "finish_reason" IN ('error', 'aborted');
