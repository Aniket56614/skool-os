-- Trip records belong to the student, not only to their route assignment, so
-- taking a child off transport no longer deletes their pickup/drop-off history.

-- DropForeignKey
ALTER TABLE "TransportTripStudent" DROP CONSTRAINT "TransportTripStudent_studentTransportId_fkey";

-- DropIndex
DROP INDEX "TransportTripStudent_tripId_studentTransportId_key";

-- Add the student, filled in from each record's assignment, then required.
ALTER TABLE "TransportTripStudent" ADD COLUMN "studentId" TEXT;

UPDATE "TransportTripStudent" AS tts
SET "studentId" = st."studentId"
FROM "StudentTransport" AS st
WHERE st."id" = tts."studentTransportId";

ALTER TABLE "TransportTripStudent" ALTER COLUMN "studentId" SET NOT NULL;

-- The assignment link becomes optional: cleared, not cascaded, when it's removed.
ALTER TABLE "TransportTripStudent" ALTER COLUMN "studentTransportId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "TransportTripStudent_studentId_idx" ON "TransportTripStudent"("studentId");

-- CreateIndex
CREATE INDEX "TransportTripStudent_studentTransportId_idx" ON "TransportTripStudent"("studentTransportId");

-- CreateIndex
CREATE UNIQUE INDEX "TransportTripStudent_tripId_studentId_key" ON "TransportTripStudent"("tripId", "studentId");

-- AddForeignKey
ALTER TABLE "TransportTripStudent" ADD CONSTRAINT "TransportTripStudent_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportTripStudent" ADD CONSTRAINT "TransportTripStudent_studentTransportId_fkey" FOREIGN KEY ("studentTransportId") REFERENCES "StudentTransport"("id") ON DELETE SET NULL ON UPDATE CASCADE;
