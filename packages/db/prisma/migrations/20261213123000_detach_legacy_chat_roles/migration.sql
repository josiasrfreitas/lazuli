-- Databases that ran the chat spike before #366 already reference UserRole.
-- Temporarily detach those columns before remove_finance_role replaces the enum.
-- In a fresh database the chat tables are created later, so this is a no-op.
DO $$
BEGIN
  IF to_regclass('"ChatSettings"') IS NOT NULL THEN
    ALTER TABLE "ChatSettings" ALTER COLUMN allowed_roles DROP DEFAULT;
    ALTER TABLE "ChatSettings" ALTER COLUMN allowed_roles TYPE text[]
      USING array_remove(allowed_roles::text[], 'FINANCE');
  END IF;
  IF to_regclass('"ChatSession"') IS NOT NULL THEN
    ALTER TABLE "ChatSession" ALTER COLUMN role TYPE text USING role::text;
  ELSIF to_regclass('"ChatUsage"') IS NOT NULL THEN
    ALTER TABLE "ChatUsage" ALTER COLUMN role TYPE text USING role::text;
  END IF;
END $$;
