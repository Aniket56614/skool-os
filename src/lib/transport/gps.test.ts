import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../../test/action-mocks";

vi.mock("@/lib/db", async () => (await import("../../../test/action-mocks")).mockDb());

import { generateGpsKey, hashGpsKey, recordGpsPings, schoolForGpsKey } from "./gps";

const prisma = () => actionEnv.db.prisma;

beforeEach(() => actionEnv.db.reset());

describe("GPS ingest", () => {
  it("finds the school by the hash of its key, never the key itself", async () => {
    const { raw, hash } = generateGpsKey();
    expect(hash).toBe(hashGpsKey(raw));
    expect(hash).not.toContain(raw);
    prisma().school.findUnique.mockResolvedValue({ id: "school-1", isActive: true });
    await expect(schoolForGpsKey(raw)).resolves.toBe("school-1");
    expect(prisma().school.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { gpsKeyHash: hash } }));
  });

  it("refuses unknown keys, keys of inactive schools and other bearer values", async () => {
    await expect(schoolForGpsKey("gps_unknown")).resolves.toBeNull();
    prisma().school.findUnique.mockResolvedValue({ id: "school-1", isActive: false });
    await expect(schoolForGpsKey(generateGpsKey().raw)).resolves.toBeNull();
    await expect(schoolForGpsKey("some-old-global-secret")).resolves.toBeNull();
  });

  it("only matches devices to the key's own school's vehicles", async () => {
    prisma().vehicle.findMany.mockResolvedValue([{ id: "veh-1", gpsDeviceId: "imei-1" }]);
    const result = await recordGpsPings("school-1", [
      { deviceId: "imei-1", latitude: 12.97, longitude: 77.59 },
      { deviceId: "imei-of-another-school", latitude: 12.9, longitude: 77.5 },
    ]);
    expect(prisma().vehicle.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { schoolId: "school-1", gpsDeviceId: { in: ["imei-1", "imei-of-another-school"] } } }));
    expect(result).toEqual({ accepted: 1, unknownDevices: ["imei-of-another-school"] });
  });
});
