import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";

/**
 * GPS integration seam. The rest of the transport module only ever reads
 * `VehicleLocation` rows; anything that can produce a `GpsPing` can feed it:
 *  - a tracker/gateway POSTing to /api/transport/gps (implemented), or
 *  - a vendor-specific webhook/poller implementing `GpsProvider` below.
 * Vehicles are matched by `Vehicle.gpsDeviceId`, within the school whose GPS
 * key the tracker sent (device ids are only unique within a school).
 */
export type GpsPing = {
  deviceId: string;
  latitude: number;
  longitude: number;
  speedKph?: number;
  heading?: number;
  recordedAt?: Date;
};

/** Adapter contract for a vendor whose payload is not our native format. */
export interface GpsProvider {
  name: string;
  parse(payload: unknown): GpsPing[];
}

export type IngestResult = { accepted: number; unknownDevices: string[] };

/** A new GPS key for a school: the raw value is shown once, only its hash is stored. */
export function generateGpsKey(): { raw: string; hash: string } {
  const raw = `gps_${randomBytes(24).toString("base64url")}`;
  return { raw, hash: hashGpsKey(raw) };
}

export function hashGpsKey(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/** The school a tracker's key belongs to, or null for an unknown (or replaced) key. */
export async function schoolForGpsKey(raw: string): Promise<string | null> {
  if (!raw.startsWith("gps_")) return null;
  const school = await prisma.school.findUnique({ where: { gpsKeyHash: hashGpsKey(raw) }, select: { id: true, isActive: true } });
  return school?.isActive ? school.id : null;
}

/** Stores pings for the school's own vehicles; a device id another school uses is just unknown here. */
export async function recordGpsPings(schoolId: string, pings: GpsPing[]): Promise<IngestResult> {
  const deviceIds = [...new Set(pings.map((p) => p.deviceId))];
  const vehicles = await prisma.vehicle.findMany({
    where: { schoolId, gpsDeviceId: { in: deviceIds } },
    select: { id: true, gpsDeviceId: true },
  });
  const byDevice = new Map(vehicles.map((v) => [v.gpsDeviceId, v.id]));

  const now = new Date();
  const rows = pings.flatMap((p) => {
    const vehicleId = byDevice.get(p.deviceId);
    if (!vehicleId) return [];
    // A tracker clock in the future would sort ahead of real positions forever.
    const recordedAt = p.recordedAt && p.recordedAt <= now ? p.recordedAt : now;
    return [{ vehicleId, latitude: p.latitude, longitude: p.longitude, speedKph: p.speedKph, heading: p.heading, recordedAt }];
  });

  if (rows.length > 0) await prisma.vehicleLocation.createMany({ data: rows });

  return { accepted: rows.length, unknownDevices: deviceIds.filter((d) => !byDevice.has(d)) };
}

export type LastLocation = { latitude: number; longitude: number; speedKph: number | null; recordedAt: Date };

/** Most recent known position per vehicle. */
export async function lastLocations(vehicleIds: string[]): Promise<Map<string, LastLocation>> {
  const result = new Map<string, LastLocation>();
  if (vehicleIds.length === 0) return result;
  const rows = await prisma.vehicleLocation.findMany({
    where: { vehicleId: { in: vehicleIds } },
    orderBy: { recordedAt: "desc" },
    distinct: ["vehicleId"],
    select: { vehicleId: true, latitude: true, longitude: true, speedKph: true, recordedAt: true },
  });
  for (const r of rows) {
    result.set(r.vehicleId, { latitude: r.latitude, longitude: r.longitude, speedKph: r.speedKph, recordedAt: r.recordedAt });
  }
  return result;
}
