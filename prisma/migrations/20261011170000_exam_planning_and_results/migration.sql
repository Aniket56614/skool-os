-- AlterTable
ALTER TABLE "School" ADD COLUMN     "examPassPercent" DECIMAL(5,2) NOT NULL DEFAULT 33,
ADD COLUMN     "examPassRule" TEXT NOT NULL DEFAULT 'EACH_SUBJECT',
ADD COLUMN     "gradeBands" JSONB;

-- AlterTable
ALTER TABLE "ExamSubject" ADD COLUMN     "invigilatorId" TEXT,
ADD COLUMN     "practicalMaxMarks" DECIMAL(6,2),
ADD COLUMN     "roomId" TEXT;

-- AlterTable
ALTER TABLE "ExamMark" ADD COLUMN     "isExempt" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "practicalMarks" DECIMAL(6,2);

-- CreateTable
CREATE TABLE "ExamStudentRemark" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "remark" TEXT NOT NULL,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExamStudentRemark_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinalResultScheme" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "academicYearId" TEXT NOT NULL,
    "weights" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinalResultScheme_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExamStudentRemark_schoolId_idx" ON "ExamStudentRemark"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "ExamStudentRemark_examId_studentId_key" ON "ExamStudentRemark"("examId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "FinalResultScheme_academicYearId_key" ON "FinalResultScheme"("academicYearId");

-- CreateIndex
CREATE INDEX "FinalResultScheme_schoolId_idx" ON "FinalResultScheme"("schoolId");

-- AddForeignKey
ALTER TABLE "ExamSubject" ADD CONSTRAINT "ExamSubject_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamSubject" ADD CONSTRAINT "ExamSubject_invigilatorId_fkey" FOREIGN KEY ("invigilatorId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamStudentRemark" ADD CONSTRAINT "ExamStudentRemark_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamStudentRemark" ADD CONSTRAINT "ExamStudentRemark_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamStudentRemark" ADD CONSTRAINT "ExamStudentRemark_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinalResultScheme" ADD CONSTRAINT "FinalResultScheme_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinalResultScheme" ADD CONSTRAINT "FinalResultScheme_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "AcademicYear"("id") ON DELETE CASCADE ON UPDATE CASCADE;

