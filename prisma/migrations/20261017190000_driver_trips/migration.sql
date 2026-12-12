CREATE TYPE "TransportTripDirection" AS ENUM ('PICKUP', 'DROP');
CREATE TYPE "TransportTripStatus" AS ENUM ('IN_PROGRESS', 'DELAYED', 'COMPLETED', 'CANCELLED');
CREATE TYPE "TransportTripStudentStatus" AS ENUM ('PICKED_UP', 'ABSENT', 'NOT_BOARDING', 'DROPPED', 'NOT_DROPPED');
CREATE TYPE "TransportReceivedBy" AS ENUM ('PARENT', 'GUARDIAN', 'AUTHORIZED_PERSON', 'OTHER');

CREATE TABLE "TransportTrip" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "routeId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "serviceDate" DATE NOT NULL,
    "direction" "TransportTripDirection" NOT NULL,
    "status" "TransportTripStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "currentStopSequence" INTEGER NOT NULL DEFAULT 1,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "delayReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "TransportTrip_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TransportTripStudent" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "studentTransportId" TEXT NOT NULL,
    "stopId" TEXT NOT NULL,
    "status" "TransportTripStudentStatus" NOT NULL,
    "receivedBy" "TransportReceivedBy",
    "markedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TransportTripStudent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DriverDailyInspection" (
    "id" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "serviceDate" DATE NOT NULL,
    "checks" JSONB NOT NULL,
    "issueNotes" TEXT,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DriverDailyInspection_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TransportTrip_driverId_serviceDate_direction_key" ON "TransportTrip"("driverId", "serviceDate", "direction");
CREATE INDEX "TransportTrip_schoolId_serviceDate_idx" ON "TransportTrip"("schoolId", "serviceDate");
CREATE INDEX "TransportTrip_routeId_serviceDate_idx" ON "TransportTrip"("routeId", "serviceDate");
CREATE UNIQUE INDEX "TransportTripStudent_tripId_studentTransportId_key" ON "TransportTripStudent"("tripId", "studentTransportId");
CREATE INDEX "TransportTripStudent_tripId_stopId_idx" ON "TransportTripStudent"("tripId", "stopId");
CREATE UNIQUE INDEX "DriverDailyInspection_driverId_vehicleId_serviceDate_key" ON "DriverDailyInspection"("driverId", "vehicleId", "serviceDate");
CREATE INDEX "DriverDailyInspection_vehicleId_serviceDate_idx" ON "DriverDailyInspection"("vehicleId", "serviceDate");

ALTER TABLE "TransportTrip" ADD CONSTRAINT "TransportTrip_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TransportTrip" ADD CONSTRAINT "TransportTrip_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "TransportRoute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TransportTrip" ADD CONSTRAINT "TransportTrip_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TransportTrip" ADD CONSTRAINT "TransportTrip_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TransportTripStudent" ADD CONSTRAINT "TransportTripStudent_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "TransportTrip"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TransportTripStudent" ADD CONSTRAINT "TransportTripStudent_studentTransportId_fkey" FOREIGN KEY ("studentTransportId") REFERENCES "StudentTransport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TransportTripStudent" ADD CONSTRAINT "TransportTripStudent_stopId_fkey" FOREIGN KEY ("stopId") REFERENCES "RouteStop"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DriverDailyInspection" ADD CONSTRAINT "DriverDailyInspection_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DriverDailyInspection" ADD CONSTRAINT "DriverDailyInspection_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
