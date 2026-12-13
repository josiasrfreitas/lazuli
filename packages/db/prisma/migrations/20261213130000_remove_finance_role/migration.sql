-- FINANCE never had access to anything. Its users become SECRETARY, which is refused at
-- sign-in as well, so nobody's access changes. They are neither deleted nor disabled.
UPDATE "User" SET "role" = 'SECRETARY' WHERE "role" = 'FINANCE';

-- AlterEnum: PostgreSQL cannot drop an enum value in place, so the type is recreated.
-- "User"."role" is the only column of this type and it has no default.
CREATE TYPE "UserRole_new" AS ENUM ('SYSTEM_ADMIN', 'ADMIN', 'COORDINATOR', 'SECRETARY', 'TEACHER');
ALTER TABLE "User" ALTER COLUMN "role" TYPE "UserRole_new" USING ("role"::text::"UserRole_new");
ALTER TYPE "UserRole" RENAME TO "UserRole_old";
ALTER TYPE "UserRole_new" RENAME TO "UserRole";
DROP TYPE "UserRole_old";
