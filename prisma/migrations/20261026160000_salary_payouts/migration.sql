-- CreateEnum
CREATE TYPE "PayoutMethod" AS ENUM ('BANK', 'UPI');

-- CreateEnum
CREATE TYPE "SalaryPayoutStatus" AS ENUM ('CREATED', 'QUEUED', 'PENDING', 'PROCESSING', 'PROCESSED', 'FAILED', 'REVERSED', 'REJECTED', 'CANCELLED');

-- AlterTable
ALTER TABLE "Payslip" ADD COLUMN     "payoutStatus" "SalaryPayoutStatus";

-- AlterTable
ALTER TABLE "SalaryStructure" ADD COLUMN     "payoutDetailsChangedAt" TIMESTAMP(3),
ADD COLUMN     "payoutDetailsChangedBy" TEXT,
ADD COLUMN     "payoutFundAccountId" TEXT,
ADD COLUMN     "payoutFundAccountKey" TEXT,
ADD COLUMN     "payoutMethod" "PayoutMethod" NOT NULL DEFAULT 'BANK',
ADD COLUMN     "upiId" TEXT;

-- CreateTable
CREATE TABLE "SchoolPayoutAccount" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "keySecretEnc" TEXT NOT NULL,
    "webhookSecretEnc" TEXT,
    "accountNumber" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SchoolPayoutAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalaryPayout" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "payslipId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "method" "PayoutMethod" NOT NULL,
    "destination" TEXT NOT NULL,
    "status" "SalaryPayoutStatus" NOT NULL DEFAULT 'CREATED',
    "gatewayPayoutId" TEXT,
    "utr" TEXT,
    "failureReason" TEXT,
    "initiatedById" TEXT NOT NULL,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalaryPayout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SchoolPayoutAccount_schoolId_key" ON "SchoolPayoutAccount"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "SalaryPayout_gatewayPayoutId_key" ON "SalaryPayout"("gatewayPayoutId");

-- CreateIndex
CREATE INDEX "SalaryPayout_runId_idx" ON "SalaryPayout"("runId");

-- CreateIndex
CREATE INDEX "SalaryPayout_payslipId_idx" ON "SalaryPayout"("payslipId");

-- CreateIndex
CREATE INDEX "SalaryPayout_schoolId_createdAt_idx" ON "SalaryPayout"("schoolId", "createdAt");

-- AddForeignKey
ALTER TABLE "SchoolPayoutAccount" ADD CONSTRAINT "SchoolPayoutAccount_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryPayout" ADD CONSTRAINT "SalaryPayout_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryPayout" ADD CONSTRAINT "SalaryPayout_runId_fkey" FOREIGN KEY ("runId") REFERENCES "PayrollRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryPayout" ADD CONSTRAINT "SalaryPayout_payslipId_fkey" FOREIGN KEY ("payslipId") REFERENCES "Payslip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

