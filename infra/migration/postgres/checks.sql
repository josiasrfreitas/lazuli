-- pg_dump reparses CHECK text during restore. PostgreSQL can flatten nested AND
-- from BETWEEN and push a varchar[] to text[] cast into ARRAY elements.
-- Reparse only the three known checks, on the same server and column types.
DO $compare$
DECLARE
  item record;
  target_definition text;
  parsed_source text;
  parsed_target text;
BEGIN
  FOR item IN SELECT * FROM pg_temp.original_checks LOOP
    SELECT pg_get_constraintdef(c.oid) INTO STRICT target_definition
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    WHERE t.relnamespace = 'public'::regnamespace AND t.relname = item.relation
      AND c.conname = item.label AND c.contype = 'c' AND c.convalidated;
    IF item.definition <> target_definition THEN
      EXECUTE format('CREATE TEMP TABLE comparison (LIKE public.%I)', item.relation);
      EXECUTE format('ALTER TABLE pg_temp.comparison ADD CONSTRAINT from_source %s, ADD CONSTRAINT from_target %s',
        item.definition, target_definition);
      SELECT pg_get_constraintdef(oid) INTO STRICT parsed_source FROM pg_constraint
        WHERE conrelid = 'pg_temp.comparison'::regclass AND conname = 'from_source';
      SELECT pg_get_constraintdef(oid) INTO STRICT parsed_target FROM pg_constraint
        WHERE conrelid = 'pg_temp.comparison'::regclass AND conname = 'from_target';
      IF parsed_source IS DISTINCT FROM parsed_target THEN
        RAISE EXCEPTION 'CHECK mismatch';
      END IF;
      DROP TABLE pg_temp.comparison;
      UPDATE pg_temp.original_checks SET equivalent = target_definition WHERE label = item.label;
    END IF;
  END LOOP;
END $compare$;
SELECT format('    CONSTRAINT %I %s', label, definition),
       format('    CONSTRAINT %I %s', label, equivalent)
FROM pg_temp.original_checks WHERE equivalent IS NOT NULL;
ROLLBACK;
