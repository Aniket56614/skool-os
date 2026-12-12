-- AlterTable
ALTER TABLE "NotificationDelivery" ADD COLUMN     "guardianId" TEXT,
ADD COLUMN     "toPhone" TEXT,
ALTER COLUMN "userId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "SchoolMessaging" ALTER COLUMN "events" SET DEFAULT ARRAY['absence', 'fees', 'ptm', 'requests']::TEXT[];

