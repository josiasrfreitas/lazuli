BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL row_security = off;
SET LOCAL timezone = 'UTC';
SET LOCAL datestyle = 'ISO, YMD';
SET LOCAL intervalstyle = 'postgres';
SET LOCAL extra_float_digits = 3;
SET LOCAL bytea_output = 'hex';
SET LOCAL search_path = pg_catalog;

-- Emit only counts and ordered digests to the local hash process. ONLY avoids counting
-- inherited rows twice. Repeated identical rows remain visible to the digest.
SELECT format(
  'SELECT count(*) FROM ONLY %1$I.%2$I;
   SELECT encode(sha256(convert_to(row_to_json(r)::text, ''UTF8'')), ''hex'') COLLATE "C"
   FROM ONLY %1$I.%2$I AS r ORDER BY 1;',
  n.nspname, c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE c.relkind IN ('r','m') AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
ORDER BY n.nspname COLLATE "C", c.relname COLLATE "C"
\gexec

SELECT format('SELECT last_value, is_called FROM %I.%I;', n.nspname, c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE c.relkind='S' AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
ORDER BY n.nspname COLLATE "C", c.relname COLLATE "C"
\gexec

SELECT extname, extversion FROM pg_extension ORDER BY extname COLLATE "C";
COMMIT;
