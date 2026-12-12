-- CreateTable
CREATE TABLE "LibrarySection" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "location" TEXT,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LibrarySection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LibrarySection_schoolId_name_key" ON "LibrarySection"("schoolId", "name");

-- AddForeignKey
ALTER TABLE "LibrarySection" ADD CONSTRAINT "LibrarySection_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "LibraryBook" ADD COLUMN "sectionId" TEXT;

-- Each distinct book category becomes a section, and its books move into it.
INSERT INTO "LibrarySection" ("id", "schoolId", "name", "updatedAt")
SELECT gen_random_uuid()::text, "schoolId", "category", CURRENT_TIMESTAMP
FROM (SELECT DISTINCT "schoolId", TRIM("category") AS "category" FROM "LibraryBook" WHERE "category" IS NOT NULL AND TRIM("category") <> '') AS c;

UPDATE "LibraryBook" b
SET "sectionId" = s."id"
FROM "LibrarySection" s
WHERE s."schoolId" = b."schoolId" AND s."name" = TRIM(b."category");

ALTER TABLE "LibraryBook" DROP COLUMN "category";

-- CreateIndex
CREATE INDEX "LibraryBook_sectionId_idx" ON "LibraryBook"("sectionId");

-- AddForeignKey
ALTER TABLE "LibraryBook" ADD CONSTRAINT "LibraryBook_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "LibrarySection"("id") ON DELETE SET NULL ON UPDATE CASCADE;
