-- CreateEnum
CREATE TYPE "SchoolPlan" AS ENUM ('BASIC', 'STANDARD', 'ADVANCED');

-- AlterTable
ALTER TABLE "School" ADD COLUMN     "plan" "SchoolPlan" NOT NULL DEFAULT 'ADVANCED';
