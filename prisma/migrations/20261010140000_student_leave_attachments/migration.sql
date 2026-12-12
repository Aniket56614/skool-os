-- AlterTable
ALTER TABLE "Attachment" ADD COLUMN "studentLeaveRequestId" TEXT;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_studentLeaveRequestId_fkey" FOREIGN KEY ("studentLeaveRequestId") REFERENCES "StudentLeaveRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
