-- Match the user conversion in remove_finance_role for historical sessions.
DO $$
BEGIN
  IF to_regclass('"ChatSettings"') IS NOT NULL THEN
    ALTER TABLE "ChatSettings" ALTER COLUMN allowed_roles TYPE "UserRole"[]
      USING allowed_roles::"UserRole"[];
    ALTER TABLE "ChatSettings" ALTER COLUMN allowed_roles
      SET DEFAULT ARRAY['SYSTEM_ADMIN', 'ADMIN']::"UserRole"[];
  END IF;
  IF to_regclass('"ChatSession"') IS NOT NULL THEN
    ALTER TABLE "ChatSession" ALTER COLUMN role TYPE "UserRole"
      USING (CASE WHEN role = 'FINANCE' THEN 'SECRETARY' ELSE role END)::"UserRole";
  ELSIF to_regclass('"ChatUsage"') IS NOT NULL THEN
    ALTER TABLE "ChatUsage" ALTER COLUMN role TYPE "UserRole"
      USING (CASE WHEN role = 'FINANCE' THEN 'SECRETARY' ELSE role END)::"UserRole";
  END IF;
END $$;
