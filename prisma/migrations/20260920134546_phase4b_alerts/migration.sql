-- CreateEnum
CREATE TYPE "AlertType" AS ENUM ('LOW_ATTENDANCE', 'REPEATED_ABSENCE', 'FEE_OVERDUE', 'TASK_OVERDUE', 'SYLLABUS_BEHIND', 'EXAM_DROP');

-- CreateEnum
CREATE TYPE "AlertSeverity" AS ENUM ('INFO', 'WARNING', 'CRITICAL');

-- CreateEnum
CREATE TYPE "AlertStatus" AS ENUM ('OPEN', 'RESOLVED');

-- AlterEnum
ALTER TYPE "NotificationCategory" ADD VALUE 'ALERT';

-- CreateTable
CREATE TABLE "Alert" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "type" "AlertType" NOT NULL,
    "severity" "AlertSeverity" NOT NULL DEFAULT 'WARNING',
    "status" "AlertStatus" NOT NULL DEFAULT 'OPEN',
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "studentId" TEXT,
    "staffId" TEXT,
    "relatedEntityType" TEXT,
    "relatedEntityId" TEXT,
    "href" TEXT,
    "reminderCount" INTEGER NOT NULL DEFAULT 0,
    "lastNotifiedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Alert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AlertSetting" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "attendanceThresholdPct" INTEGER NOT NULL DEFAULT 75,
    "repeatedAbsenceDays" INTEGER NOT NULL DEFAULT 3,
    "feeReminderIntervalDays" INTEGER NOT NULL DEFAULT 7,
    "feeReminderMaxCount" INTEGER NOT NULL DEFAULT 4,
    "examDropPoints" INTEGER NOT NULL DEFAULT 10,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AlertSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Alert_schoolId_status_idx" ON "Alert"("schoolId", "status");

-- CreateIndex
CREATE INDEX "Alert_type_idx" ON "Alert"("type");

-- CreateIndex
CREATE UNIQUE INDEX "Alert_schoolId_dedupeKey_key" ON "Alert"("schoolId", "dedupeKey");

-- CreateIndex
CREATE UNIQUE INDEX "AlertSetting_schoolId_key" ON "AlertSetting"("schoolId");

-- AddForeignKey
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AlertSetting" ADD CONSTRAINT "AlertSetting_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
