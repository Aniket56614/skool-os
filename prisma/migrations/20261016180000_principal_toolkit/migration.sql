-- CreateEnum
CREATE TYPE "PromotionOutcome" AS ENUM ('PROMOTED', 'DETAINED', 'GRADUATED', 'LEFT');

-- CreateEnum
CREATE TYPE "SchoolEventType" AS ENUM ('GENERAL', 'MEETING', 'SPORTS', 'CULTURAL', 'CELEBRATION', 'COMPETITION', 'TRIP', 'OTHER');

-- CreateEnum
CREATE TYPE "EventAudience" AS ENUM ('EVERYONE', 'STAFF', 'FAMILIES');

-- CreateEnum
CREATE TYPE "PtmBookingStatus" AS ENUM ('BOOKED', 'ATTENDED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "ConductKind" AS ENUM ('CONCERN', 'MERIT');

-- CreateEnum
CREATE TYPE "ConductSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "ConductStatus" AS ENUM ('OPEN', 'RESOLVED');

-- CreateEnum
CREATE TYPE "LessonPlanStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'CHANGES_REQUESTED');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterEnum
ALTER TYPE "AlertType" ADD VALUE 'BEHAVIOUR_CONCERN';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "dailyDigest" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "StudentPromotion" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "fromYearId" TEXT NOT NULL,
    "toYearId" TEXT NOT NULL,
    "fromClassId" TEXT NOT NULL,
    "fromSectionId" TEXT NOT NULL,
    "fromLabel" TEXT NOT NULL,
    "toClassId" TEXT,
    "toSectionId" TEXT,
    "toLabel" TEXT,
    "outcome" "PromotionOutcome" NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentPromotion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Substitution" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "slotId" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "absentStaffId" TEXT NOT NULL,
    "substituteStaffId" TEXT NOT NULL,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Substitution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SchoolEvent" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "type" "SchoolEventType" NOT NULL DEFAULT 'GENERAL',
    "audience" "EventAudience" NOT NULL DEFAULT 'EVERYONE',
    "classIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "startTime" TEXT,
    "endTime" TEXT,
    "location" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SchoolEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PtmSession" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "slotMinutes" INTEGER NOT NULL DEFAULT 10,
    "sectionIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "instructions" TEXT,
    "bookingOpen" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PtmSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PtmBooking" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "slotTime" TEXT NOT NULL,
    "bookedById" TEXT,
    "status" "PtmBookingStatus" NOT NULL DEFAULT 'BOOKED',
    "parentNote" TEXT,
    "teacherNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PtmBooking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConductRecord" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "kind" "ConductKind" NOT NULL,
    "category" TEXT NOT NULL,
    "severity" "ConductSeverity" NOT NULL DEFAULT 'LOW',
    "occurredOn" DATE NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "actionTaken" TEXT,
    "followUpOn" DATE,
    "status" "ConductStatus" NOT NULL DEFAULT 'OPEN',
    "confidential" BOOLEAN NOT NULL DEFAULT false,
    "shareWithParent" BOOLEAN NOT NULL DEFAULT false,
    "points" INTEGER NOT NULL DEFAULT 0,
    "reportedById" TEXT NOT NULL,
    "reportedByName" TEXT NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "resolutionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConductRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LessonPlan" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "weekStart" DATE NOT NULL,
    "topics" TEXT NOT NULL,
    "objectives" TEXT,
    "activities" TEXT,
    "resources" TEXT,
    "assessment" TEXT,
    "status" "LessonPlanStatus" NOT NULL DEFAULT 'DRAFT',
    "submittedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "reviewedByName" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewComment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LessonPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClassObservation" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "observerId" TEXT NOT NULL,
    "observerName" TEXT NOT NULL,
    "observedOn" DATE NOT NULL,
    "classLabel" TEXT,
    "subjectName" TEXT,
    "ratings" JSONB NOT NULL,
    "overall" INTEGER NOT NULL,
    "strengths" TEXT,
    "improvements" TEXT,
    "sharedAt" TIMESTAMP(3),
    "acknowledgedAt" TIMESTAMP(3),
    "teacherComment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClassObservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoScholasticArea" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CoScholasticArea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoScholasticGrade" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "areaId" TEXT NOT NULL,
    "grade" TEXT NOT NULL,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CoScholasticGrade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CertificateRequest" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "type" "CertificateType" NOT NULL,
    "purpose" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "requestedByName" TEXT NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'PENDING',
    "certificateId" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewComment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CertificateRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConcessionRequest" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "concessionId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "requestedByName" TEXT NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewComment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConcessionRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StudentPromotion_schoolId_toYearId_idx" ON "StudentPromotion"("schoolId", "toYearId");

-- CreateIndex
CREATE INDEX "StudentPromotion_schoolId_fromYearId_fromClassId_idx" ON "StudentPromotion"("schoolId", "fromYearId", "fromClassId");

-- CreateIndex
CREATE UNIQUE INDEX "StudentPromotion_studentId_toYearId_key" ON "StudentPromotion"("studentId", "toYearId");

-- CreateIndex
CREATE INDEX "Substitution_schoolId_date_idx" ON "Substitution"("schoolId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Substitution_slotId_date_key" ON "Substitution"("slotId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Substitution_substituteStaffId_date_periodId_key" ON "Substitution"("substituteStaffId", "date", "periodId");

-- CreateIndex
CREATE INDEX "SchoolEvent_schoolId_startDate_idx" ON "SchoolEvent"("schoolId", "startDate");

-- CreateIndex
CREATE INDEX "PtmSession_schoolId_date_idx" ON "PtmSession"("schoolId", "date");

-- CreateIndex
CREATE INDEX "PtmBooking_schoolId_idx" ON "PtmBooking"("schoolId");

-- CreateIndex
CREATE INDEX "PtmBooking_staffId_idx" ON "PtmBooking"("staffId");

-- CreateIndex
CREATE UNIQUE INDEX "PtmBooking_sessionId_studentId_key" ON "PtmBooking"("sessionId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "PtmBooking_sessionId_staffId_slotTime_key" ON "PtmBooking"("sessionId", "staffId", "slotTime");

-- CreateIndex
CREATE INDEX "ConductRecord_schoolId_studentId_idx" ON "ConductRecord"("schoolId", "studentId");

-- CreateIndex
CREATE INDEX "ConductRecord_schoolId_status_idx" ON "ConductRecord"("schoolId", "status");

-- CreateIndex
CREATE INDEX "ConductRecord_schoolId_occurredOn_idx" ON "ConductRecord"("schoolId", "occurredOn");

-- CreateIndex
CREATE INDEX "LessonPlan_schoolId_status_idx" ON "LessonPlan"("schoolId", "status");

-- CreateIndex
CREATE INDEX "LessonPlan_schoolId_weekStart_idx" ON "LessonPlan"("schoolId", "weekStart");

-- CreateIndex
CREATE UNIQUE INDEX "LessonPlan_staffId_sectionId_subjectId_weekStart_key" ON "LessonPlan"("staffId", "sectionId", "subjectId", "weekStart");

-- CreateIndex
CREATE INDEX "ClassObservation_schoolId_staffId_idx" ON "ClassObservation"("schoolId", "staffId");

-- CreateIndex
CREATE UNIQUE INDEX "CoScholasticArea_schoolId_name_key" ON "CoScholasticArea"("schoolId", "name");

-- CreateIndex
CREATE INDEX "CoScholasticGrade_schoolId_idx" ON "CoScholasticGrade"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "CoScholasticGrade_examId_studentId_areaId_key" ON "CoScholasticGrade"("examId", "studentId", "areaId");

-- CreateIndex
CREATE INDEX "CertificateRequest_schoolId_status_idx" ON "CertificateRequest"("schoolId", "status");

-- CreateIndex
CREATE INDEX "CertificateRequest_studentId_idx" ON "CertificateRequest"("studentId");

-- CreateIndex
CREATE INDEX "ConcessionRequest_schoolId_status_idx" ON "ConcessionRequest"("schoolId", "status");

-- CreateIndex
CREATE INDEX "ConcessionRequest_studentId_idx" ON "ConcessionRequest"("studentId");

-- AddForeignKey
ALTER TABLE "StudentPromotion" ADD CONSTRAINT "StudentPromotion_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentPromotion" ADD CONSTRAINT "StudentPromotion_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentPromotion" ADD CONSTRAINT "StudentPromotion_fromYearId_fkey" FOREIGN KEY ("fromYearId") REFERENCES "AcademicYear"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentPromotion" ADD CONSTRAINT "StudentPromotion_toYearId_fkey" FOREIGN KEY ("toYearId") REFERENCES "AcademicYear"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Substitution" ADD CONSTRAINT "Substitution_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Substitution" ADD CONSTRAINT "Substitution_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "TimetableSlot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Substitution" ADD CONSTRAINT "Substitution_absentStaffId_fkey" FOREIGN KEY ("absentStaffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Substitution" ADD CONSTRAINT "Substitution_substituteStaffId_fkey" FOREIGN KEY ("substituteStaffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SchoolEvent" ADD CONSTRAINT "SchoolEvent_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtmSession" ADD CONSTRAINT "PtmSession_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtmBooking" ADD CONSTRAINT "PtmBooking_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtmBooking" ADD CONSTRAINT "PtmBooking_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "PtmSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtmBooking" ADD CONSTRAINT "PtmBooking_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtmBooking" ADD CONSTRAINT "PtmBooking_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConductRecord" ADD CONSTRAINT "ConductRecord_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConductRecord" ADD CONSTRAINT "ConductRecord_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LessonPlan" ADD CONSTRAINT "LessonPlan_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LessonPlan" ADD CONSTRAINT "LessonPlan_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LessonPlan" ADD CONSTRAINT "LessonPlan_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LessonPlan" ADD CONSTRAINT "LessonPlan_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassObservation" ADD CONSTRAINT "ClassObservation_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassObservation" ADD CONSTRAINT "ClassObservation_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoScholasticArea" ADD CONSTRAINT "CoScholasticArea_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoScholasticGrade" ADD CONSTRAINT "CoScholasticGrade_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoScholasticGrade" ADD CONSTRAINT "CoScholasticGrade_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoScholasticGrade" ADD CONSTRAINT "CoScholasticGrade_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoScholasticGrade" ADD CONSTRAINT "CoScholasticGrade_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "CoScholasticArea"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CertificateRequest" ADD CONSTRAINT "CertificateRequest_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CertificateRequest" ADD CONSTRAINT "CertificateRequest_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConcessionRequest" ADD CONSTRAINT "ConcessionRequest_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConcessionRequest" ADD CONSTRAINT "ConcessionRequest_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConcessionRequest" ADD CONSTRAINT "ConcessionRequest_concessionId_fkey" FOREIGN KEY ("concessionId") REFERENCES "FeeConcession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

