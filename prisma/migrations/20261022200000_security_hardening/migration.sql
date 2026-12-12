-- Authenticator codes are accepted once: the last accepted 30-second step.
ALTER TABLE "User" ADD COLUMN "totpLastStep" INTEGER;

-- Each school has its own GPS ingest key (stored hashed), and GPS device ids
-- are unique within a school instead of across the platform.
ALTER TABLE "School" ADD COLUMN "gpsKeyHash" TEXT;
ALTER TABLE "School" ADD COLUMN "gpsKeyCreatedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "School_gpsKeyHash_key" ON "School"("gpsKeyHash");

DROP INDEX "Vehicle_gpsDeviceId_key";
CREATE UNIQUE INDEX "Vehicle_schoolId_gpsDeviceId_key" ON "Vehicle"("schoolId", "gpsDeviceId");
