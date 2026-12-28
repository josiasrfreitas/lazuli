-- Restoring a student deleted by mistake brings back memberships as they were, some of them in
-- classes already archived. The row returns to its own class, so it is not a new entry.
CREATE OR REPLACE FUNCTION "lazuli_assert_enrollment_row"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  class_status "ClassStatus";
BEGIN
  IF NEW."deleted_at" IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD."deleted_at" IS NOT NULL AND NEW."class_id" = OLD."class_id" THEN
      RETURN NEW;
    END IF;
  END IF;

  SELECT "status" INTO class_status
  FROM "Class"
  WHERE "id" = NEW."class_id" AND "deleted_at" IS NULL;

  IF class_status = 'ARCHIVED' THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      CONSTRAINT = 'Enrollment_class_not_archived_check',
      MESSAGE = 'Enrollment_class_not_archived_check: cannot create or move an enrollment into an archived class.';
  END IF;

  RETURN NEW;
END;
$$;
