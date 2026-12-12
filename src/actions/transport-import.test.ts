import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/guard", async () => (await import("../../test/action-mocks")).mockGuard());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { importTransportStudents } from "./transport-import";

const prisma = () => actionEnv.db.prisma;
const ROUTES = [
  {
    id: "r-north",
    name: "North Route",
    isActive: true,
    vehicle: { registrationNumber: "MH12AB1201", capacity: 2 },
    stops: [
      { id: "s-market", name: "Main Market", sequence: 1 },
      { id: "s-temple", name: "Temple Road", sequence: 2 },
    ],
  },
  { id: "r-east", name: "East Route", isActive: false, vehicle: null, stops: [{ id: "s-east", name: "Depot", sequence: 1 }] },
];
const student = (id: string, admissionNumber: string, transport: object | null = null) => ({ id, admissionNumber, firstName: id, lastName: "", transport });

beforeEach(() => {
  actionEnv.db.reset();
  actionEnv.session = sessionFor("PRINCIPAL");
  prisma().transportRoute.findMany.mockResolvedValue(ROUTES);
  prisma().studentTransport.groupBy.mockResolvedValue([{ routeId: "r-north", _count: 1 }]);
  prisma().studentTransport.upsert.mockImplementation(async ({ create }: { create: object }) => ({ id: "st-new", ...create }));
});

describe("importTransportStudents", () => {
  it("assigns new students and moves existing ones, matching stops by name or number", async () => {
    prisma().student.findMany.mockResolvedValue([student("a", "ADM1"), student("b", "ADM2", { id: "st-b", routeId: "r-north", stopId: "s-market" })]);
    const result = await importTransportStudents([
      { row: 2, admissionNumber: "adm1", route: "north route", stop: "2" },
      { row: 3, admissionNumber: "ADM2", route: "North Route", stop: "2. Temple Road" },
    ]);
    expect(result).toMatchObject({ created: 1, updated: 1, skipped: [] });
    expect(prisma().studentTransport.upsert.mock.calls.map((c: [{ update: { stopId: string } }]) => c[0].update.stopId)).toEqual(["s-temple", "s-temple"]);
  });

  it("leaves a student already at that stop alone", async () => {
    prisma().student.findMany.mockResolvedValue([student("b", "ADM2", { id: "st-b", routeId: "r-north", stopId: "s-market" })]);
    const result = await importTransportStudents([{ row: 2, admissionNumber: "ADM2", route: "North Route", stop: "Main Market" }]);
    expect(result).toMatchObject({ imported: 0, skipped: [] });
    expect(prisma().studentTransport.upsert).not.toHaveBeenCalled();
  });

  it("enforces seats across the whole file", async () => {
    prisma().student.findMany.mockResolvedValue([student("a", "ADM1"), student("c", "ADM3")]);
    const result = await importTransportStudents([
      { row: 2, admissionNumber: "ADM1", route: "North Route", stop: "Main Market" },
      { row: 3, admissionNumber: "ADM3", route: "North Route", stop: "Main Market" },
    ]);
    expect(result.created).toBe(1);
    expect(result.skipped).toEqual([{ row: 3, reason: "MH12AB1201 on North Route is full (2 seats)" }]);
  });

  it("explains unknown students, routes and stops, inactive routes and duplicates", async () => {
    prisma().student.findMany.mockResolvedValue([student("a", "ADM1"), student("b", "ADM2"), student("c", "ADM3"), student("d", "ADM4")]);
    const result = await importTransportStudents([
      { row: 2, admissionNumber: "ADM404", route: "North Route", stop: "1" },
      { row: 3, admissionNumber: "ADM1", route: "South Route", stop: "1" },
      { row: 4, admissionNumber: "ADM2", route: "North Route", stop: "Nowhere" },
      { row: 5, admissionNumber: "ADM3", route: "East Route", stop: "Depot" },
      { row: 6, admissionNumber: "ADM4", route: "North Route", stop: "1" },
      { row: 7, admissionNumber: "adm4", route: "North Route", stop: "2" },
    ]);
    expect(result.created).toBe(1);
    expect(result.skipped.map((s) => s.reason)).toEqual([
      'No active student with admission number "ADM404"',
      'No route named "South Route"',
      'North Route has no stop "Nowhere"',
      "East Route is inactive",
      "adm4 appears more than once in the file",
    ]);
  });

  it("is limited to transport managers", async () => {
    actionEnv.session = sessionFor("TEACHER");
    await expect(importTransportStudents([])).rejects.toThrow("permission");
  });
});
