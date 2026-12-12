-- AlterTable
ALTER TABLE "PlatformSettings" ADD COLUMN     "bankAccountName" TEXT,
ADD COLUMN     "bankAccountNumber" TEXT,
ADD COLUMN     "bankIfsc" TEXT,
ADD COLUMN     "bankName" TEXT,
ADD COLUMN     "upiId" TEXT;

-- CreateTable
CREATE TABLE "PlatformPaymentGateway" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "keyId" TEXT NOT NULL,
    "keySecretEnc" TEXT NOT NULL,
    "webhookSecretEnc" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformPaymentGateway_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoicePaymentOrder" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "gatewayOrderId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "status" "PaymentOrderStatus" NOT NULL DEFAULT 'CREATED',
    "gatewayPaymentId" TEXT,
    "createdById" TEXT NOT NULL,
    "failureReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InvoicePaymentOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InvoicePaymentOrder_gatewayOrderId_key" ON "InvoicePaymentOrder"("gatewayOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "InvoicePaymentOrder_gatewayPaymentId_key" ON "InvoicePaymentOrder"("gatewayPaymentId");

-- CreateIndex
CREATE INDEX "InvoicePaymentOrder_invoiceId_idx" ON "InvoicePaymentOrder"("invoiceId");

-- CreateIndex
CREATE INDEX "InvoicePaymentOrder_schoolId_status_idx" ON "InvoicePaymentOrder"("schoolId", "status");

-- AddForeignKey
ALTER TABLE "InvoicePaymentOrder" ADD CONSTRAINT "InvoicePaymentOrder_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoicePaymentOrder" ADD CONSTRAINT "InvoicePaymentOrder_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

