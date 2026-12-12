-- Leave is tracked through approved leave requests (attendance is marked LEAVE),
-- so ON_LEAVE is no longer an employment status. Move existing rows back to ACTIVE.
UPDATE "Staff" SET "employmentStatus" = 'ACTIVE' WHERE "employmentStatus" = 'ON_LEAVE';

-- AlterEnum
BEGIN;
CREATE TYPE "EmploymentStatus_new" AS ENUM ('ACTIVE', 'RESIGNED', 'TERMINATED');
ALTER TABLE "Staff" ALTER COLUMN "employmentStatus" DROP DEFAULT;
ALTER TABLE "Staff" ALTER COLUMN "employmentStatus" TYPE "EmploymentStatus_new" USING ("employmentStatus"::text::"EmploymentStatus_new");
ALTER TYPE "EmploymentStatus" RENAME TO "EmploymentStatus_old";
ALTER TYPE "EmploymentStatus_new" RENAME TO "EmploymentStatus";
DROP TYPE "EmploymentStatus_old";
ALTER TABLE "Staff" ALTER COLUMN "employmentStatus" SET DEFAULT 'ACTIVE';
COMMIT;
