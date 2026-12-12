-- CreateTable
CREATE TABLE "SectionSubjectPlan" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "staffId" TEXT,
    "periodsPerWeek" INTEGER NOT NULL,
    "academicYearId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SectionSubjectPlan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SectionSubjectPlan_schoolId_academicYearId_idx" ON "SectionSubjectPlan"("schoolId", "academicYearId");

-- CreateIndex
CREATE INDEX "SectionSubjectPlan_staffId_idx" ON "SectionSubjectPlan"("staffId");

-- CreateIndex
CREATE UNIQUE INDEX "SectionSubjectPlan_sectionId_subjectId_academicYearId_key" ON "SectionSubjectPlan"("sectionId", "subjectId", "academicYearId");

-- AddForeignKey
ALTER TABLE "SectionSubjectPlan" ADD CONSTRAINT "SectionSubjectPlan_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SectionSubjectPlan" ADD CONSTRAINT "SectionSubjectPlan_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SectionSubjectPlan" ADD CONSTRAINT "SectionSubjectPlan_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SectionSubjectPlan" ADD CONSTRAINT "SectionSubjectPlan_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SectionSubjectPlan" ADD CONSTRAINT "SectionSubjectPlan_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "AcademicYear"("id") ON DELETE CASCADE ON UPDATE CASCADE;
