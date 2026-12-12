-- AlterTable
ALTER TABLE "EmailLog" ADD COLUMN     "via" TEXT NOT NULL DEFAULT 'platform';

-- CreateTable
CREATE TABLE "SchoolTwilioAccount" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "accountSid" TEXT NOT NULL,
    "authTokenEnc" TEXT NOT NULL,
    "whatsappFrom" TEXT,
    "smsFrom" TEXT,
    "whatsappContentSid" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SchoolTwilioAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SchoolEmailAccount" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "port" INTEGER NOT NULL,
    "secure" BOOLEAN NOT NULL,
    "username" TEXT NOT NULL,
    "passwordEnc" TEXT NOT NULL,
    "fromEmail" TEXT,
    "fromName" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SchoolEmailAccount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SchoolTwilioAccount_schoolId_key" ON "SchoolTwilioAccount"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "SchoolEmailAccount_schoolId_key" ON "SchoolEmailAccount"("schoolId");

-- AddForeignKey
ALTER TABLE "SchoolTwilioAccount" ADD CONSTRAINT "SchoolTwilioAccount_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SchoolEmailAccount" ADD CONSTRAINT "SchoolEmailAccount_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
