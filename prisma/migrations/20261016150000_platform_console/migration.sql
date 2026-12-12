-- CreateEnum
CREATE TYPE "PlanEventKind" AS ENUM ('CREATED', 'TRIAL_STARTED', 'PLAN_CHANGED', 'EXPIRY_CHANGED', 'CONVERTED', 'RENEWED', 'DEACTIVATED', 'REACTIVATED', 'DELETION_SCHEDULED', 'DELETION_CANCELLED', 'DELETED');

-- CreateEnum
CREATE TYPE "TrialRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "Attachment" ADD COLUMN     "ticketMessageId" TEXT;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "autoCreated" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "gstRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "remindersSent" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "sentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "PlatformAnnouncement" ADD COLUMN     "scheduledFor" TIMESTAMP(3),
ADD COLUMN     "schoolIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "sentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "School" ADD COLUMN     "gstin" TEXT,
ADD COLUMN     "readOnlyMessage" TEXT,
ADD COLUMN     "readOnlyUntil" TIMESTAMP(3),
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "SupportTicket" ADD COLUMN     "assignedToId" TEXT;

-- AlterTable
ALTER TABLE "SupportTicketMessage" ADD COLUMN     "isInternal" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "sessionEpoch" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "SchoolNote" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "authorId" TEXT,
    "authorName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SchoolNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SchoolContact" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "notes" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SchoolContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SchoolPlanEvent" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT,
    "schoolName" TEXT NOT NULL,
    "kind" "PlanEventKind" NOT NULL,
    "fromPlan" "SchoolPlan",
    "toPlan" "SchoolPlan",
    "isTrial" BOOLEAN NOT NULL DEFAULT false,
    "planExpiresAt" TIMESTAMP(3),
    "note" TEXT,
    "actorName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SchoolPlanEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoginEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "schoolId" TEXT,
    "email" TEXT NOT NULL,
    "success" BOOLEAN NOT NULL,
    "reason" TEXT,
    "ip" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrialRequest" (
    "id" TEXT NOT NULL,
    "schoolName" TEXT NOT NULL,
    "contactName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "city" TEXT,
    "state" TEXT,
    "studentCount" INTEGER,
    "message" TEXT,
    "status" "TrialRequestStatus" NOT NULL DEFAULT 'PENDING',
    "decidedByName" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "schoolId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TrialRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "businessName" TEXT NOT NULL DEFAULT '',
    "businessAddress" TEXT NOT NULL DEFAULT '',
    "businessGstin" TEXT,
    "businessState" TEXT,
    "gstRate" DECIMAL(5,2) NOT NULL DEFAULT 18,
    "autoInvoice" BOOLEAN NOT NULL DEFAULT false,
    "autoInvoiceDaysBefore" INTEGER NOT NULL DEFAULT 15,
    "ticketSlaHours" INTEGER NOT NULL DEFAULT 24,
    "maintenanceUntil" TIMESTAMP(3),
    "maintenanceMessage" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SavedReply" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SavedReply_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SchoolNote_schoolId_createdAt_idx" ON "SchoolNote"("schoolId", "createdAt");

-- CreateIndex
CREATE INDEX "SchoolContact_schoolId_idx" ON "SchoolContact"("schoolId");

-- CreateIndex
CREATE INDEX "SchoolPlanEvent_schoolId_createdAt_idx" ON "SchoolPlanEvent"("schoolId", "createdAt");

-- CreateIndex
CREATE INDEX "SchoolPlanEvent_kind_createdAt_idx" ON "SchoolPlanEvent"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "LoginEvent_schoolId_createdAt_idx" ON "LoginEvent"("schoolId", "createdAt");

-- CreateIndex
CREATE INDEX "LoginEvent_success_createdAt_idx" ON "LoginEvent"("success", "createdAt");

-- CreateIndex
CREATE INDEX "LoginEvent_email_createdAt_idx" ON "LoginEvent"("email", "createdAt");

-- CreateIndex
CREATE INDEX "TrialRequest_status_createdAt_idx" ON "TrialRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "PlatformAnnouncement_sentAt_scheduledFor_idx" ON "PlatformAnnouncement"("sentAt", "scheduledFor");

-- CreateIndex
CREATE INDEX "SupportTicket_assignedToId_status_idx" ON "SupportTicket"("assignedToId", "status");

-- AddForeignKey
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SchoolNote" ADD CONSTRAINT "SchoolNote_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SchoolContact" ADD CONSTRAINT "SchoolContact_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SchoolPlanEvent" ADD CONSTRAINT "SchoolPlanEvent_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoginEvent" ADD CONSTRAINT "LoginEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoginEvent" ADD CONSTRAINT "LoginEvent_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrialRequest" ADD CONSTRAINT "TrialRequest_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_ticketMessageId_fkey" FOREIGN KEY ("ticketMessageId") REFERENCES "SupportTicketMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Announcements sent before scheduling existed went out when they were created.
UPDATE "PlatformAnnouncement" SET "sentAt" = "createdAt" WHERE "sentAt" IS NULL;

-- Start every existing school's plan history with the day it joined.
INSERT INTO "SchoolPlanEvent" ("id", "schoolId", "schoolName", "kind", "toPlan", "isTrial", "planExpiresAt", "actorName", "createdAt")
SELECT 'pe' || md5(random()::text || "id"), "id", "name",
       CASE WHEN "planIsTrial" THEN 'TRIAL_STARTED'::"PlanEventKind" ELSE 'CREATED'::"PlanEventKind" END,
       "plan", "planIsTrial", "planExpiresAt", 'Before history', "createdAt"
FROM "School";
