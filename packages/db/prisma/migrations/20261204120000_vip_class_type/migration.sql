ALTER TYPE "ClassScheduleType" ADD VALUE 'VIP';
ALTER TABLE "Class" DROP CONSTRAINT "Class_regular_requires_shared_stage_check",
  ADD CONSTRAINT "Class_regular_requires_shared_stage_check" CHECK ((schedule_type <> 'PERSONALIZED') = (shared_stage_id IS NOT NULL));
ALTER TABLE "SemesterClassPlan" DROP CONSTRAINT "SemesterClassPlan_stage_kind_check",
  ADD CONSTRAINT "SemesterClassPlan_stage_kind_check" CHECK ((schedule_type <> 'PERSONALIZED') = (shared_stage_id IS NOT NULL));

CREATE OR REPLACE FUNCTION "lazuli_assert_progress_row"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  context record;
BEGIN
  IF NEW."deleted_at" IS NOT NULL THEN
    RETURN NEW;
  END IF;

  SELECT
    e."entry_date",
    e."exit_date",
    c."schedule_type",
    c."shared_stage_id",
    t."status" AS "track_status"
  INTO context
  FROM "Enrollment" e
  JOIN "Class" c ON c."id" = e."class_id"
  JOIN "Stage" s ON s."id" = NEW."stage_id"
  JOIN "Track" t ON t."id" = s."track_id"
  WHERE e."id" = NEW."enrollment_id"
    AND e."deleted_at" IS NULL
    AND c."deleted_at" IS NULL
    AND s."deleted_at" IS NULL
    AND t."deleted_at" IS NULL;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF context."track_status" = 'LEGACY' AND NOT "lazuli_allow_legacy_enrollment"() THEN
    IF TG_OP = 'INSERT' THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514',
        CONSTRAINT = 'PedagogicalProgress_legacy_track_blocked_check',
        MESSAGE = 'PedagogicalProgress_legacy_track_blocked_check: cannot create new progress on a legacy track without the legacy enrollment override flag.';
    ELSIF NEW."stage_id" IS DISTINCT FROM OLD."stage_id"
      OR NEW."enrollment_id" IS DISTINCT FROM OLD."enrollment_id" THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514',
        CONSTRAINT = 'PedagogicalProgress_legacy_track_blocked_check',
        MESSAGE = 'PedagogicalProgress_legacy_track_blocked_check: cannot create new progress on a legacy track without the legacy enrollment override flag.';
    END IF;
  END IF;

  IF NEW."start_date" < context."entry_date"
    OR (
      context."exit_date" IS NOT NULL
      AND COALESCE(NEW."end_date", 'infinity'::date) > context."exit_date"
    ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      CONSTRAINT = 'PedagogicalProgress_within_enrollment_window_check',
      MESSAGE = 'PedagogicalProgress_within_enrollment_window_check: pedagogical progress window must stay inside the enrollment window.';
  END IF;

  IF NEW."end_date" IS NULL
    AND context."schedule_type" <> 'PERSONALIZED'
    AND NEW."stage_id" IS DISTINCT FROM context."shared_stage_id" THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      CONSTRAINT = 'PedagogicalProgress_regular_stage_match_check',
      MESSAGE = 'PedagogicalProgress_regular_stage_match_check: active progress for a regular class must match the class shared stage.';
  END IF;

  RETURN NEW;
END;
$$;

-- Serialize enrollment changes for a VIP class and allow successive, non-overlapping pupils.
CREATE FUNCTION lazuli_guard_vip_enrollment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM id FROM "Class" WHERE id = NEW.class_id AND schedule_type::text = 'VIP' FOR UPDATE;
  IF FOUND AND EXISTS (
    SELECT 1 FROM "Enrollment" e WHERE e.class_id = NEW.class_id AND e.id <> NEW.id
      AND e.deleted_at IS NULL
      AND daterange(e.entry_date, e.exit_date, '[)') && daterange(NEW.entry_date, NEW.exit_date, '[)')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Turma VIP já possui aluno neste período.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER enrollment_vip_one_pupil BEFORE INSERT OR UPDATE OF class_id, entry_date, exit_date, deleted_at
ON "Enrollment" FOR EACH ROW WHEN (NEW.deleted_at IS NULL) EXECUTE FUNCTION lazuli_guard_vip_enrollment();
ALTER TABLE "Class" ADD CONSTRAINT "Class_vip_capacity_check" CHECK (schedule_type::text <> 'VIP' OR capacity = 1);
