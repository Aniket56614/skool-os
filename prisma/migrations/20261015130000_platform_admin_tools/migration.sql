-- CreateEnum
CREATE TYPE "SupportAccessMode" AS ENUM ('READ_ONLY', 'FULL_ACCESS');

-- AlterTable
ALTER TABLE "School" ADD COLUMN     "planExpiresAt" TIMESTAMP(3),
ADD COLUMN     "planIsTrial" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "extraModules" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "disabledModules" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "maxStudents" INTEGER,
ADD COLUMN     "maxStaff" INTEGER;

-- CreateTable
CREATE TABLE "SupportSession" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "superAdminId" TEXT NOT NULL,
    "superAdminName" TEXT NOT NULL,
    "targetUserId" TEXT NOT NULL,
    "targetUserLabel" TEXT NOT NULL,
    "mode" "SupportAccessMode" NOT NULL,
    "reason" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "SupportSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformAnnouncement" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "plan" "SchoolPlan",
    "schoolCount" INTEGER NOT NULL,
    "recipientCount" INTEGER NOT NULL,
    "createdById" TEXT,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformAnnouncement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SupportSession_schoolId_startedAt_idx" ON "SupportSession"("schoolId", "startedAt");

-- CreateIndex
CREATE INDEX "SupportSession_superAdminId_idx" ON "SupportSession"("superAdminId");

-- CreateIndex
CREATE INDEX "PlatformAnnouncement_createdAt_idx" ON "PlatformAnnouncement"("createdAt");

-- AddForeignKey
ALTER TABLE "SupportSession" ADD CONSTRAINT "SupportSession_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportSession" ADD CONSTRAINT "SupportSession_superAdminId_fkey" FOREIGN KEY ("superAdminId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
