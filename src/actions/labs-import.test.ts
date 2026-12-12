import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/guard", async () => {
  const mocks = await import("../../test/action-mocks");
  return { ...(await mocks.mockGuard()), assertAuthenticated: vi.fn(async () => mocks.actionEnv.session) };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { importEquipment, importLabs } from "./labs-import";

const prisma = () => actionEnv.db.prisma;
const LABS = [
  { id: "lab-bio", name: "Biology Lab", inChargeId: "staff-bio" },
  { id: "lab-phy", name: "Physics Lab", inChargeId: "staff-phy" },
];

beforeEach(() => {
  actionEnv.db.reset();
  prisma().lab.findMany.mockResolvedValue(LABS.map((l) => ({ ...l })));
  prisma().lab.create.mockImplementation(async ({ data }: { data: object }) => ({ id: "new-lab", ...data }));
  prisma().lab.update.mockImplementation(async ({ data }: { data: object }) => ({ id: "lab-bio", ...data }));
  prisma().labEquipment.create.mockImplementation(async ({ data }: { data: object }) => ({ id: "eq-new", ...data }));
  prisma().labEquipment.update.mockImplementation(async ({ data }: { data: object }) => ({ id: "eq-1", ...data }));
});

describe("importLabs", () => {
  beforeEach(() => {
    actionEnv.session = sessionFor("PRINCIPAL");
    prisma().staff.findMany.mockResolvedValue([{ id: "staff-9", employeeId: "EMP009" }]);
  });

  it("creates new labs and updates ones with the same name", async () => {
    const result = await importLabs([
      { row: 2, name: "biology lab", type: "Biology", inCharge: "emp009", status: "Closed" },
      { row: 3, name: "Computer Lab", type: "Computer lab", capacity: "30" },
    ]);
    expect(result).toMatchObject({ created: 1, updated: 1, skipped: [] });
    expect(prisma().lab.update.mock.calls[0][0].data).toMatchObject({ type: "BIOLOGY", inChargeId: "staff-9", isActive: false });
    expect(prisma().lab.create.mock.calls[0][0].data).toMatchObject({ name: "Computer Lab", type: "COMPUTER", capacity: 30, isActive: true });
  });

  it("explains bad types and unknown in-charges", async () => {
    const result = await importLabs([
      { row: 2, name: "Art Room", type: "Pottery" },
      { row: 3, name: "Chem Lab", type: "Chemistry", inCharge: "EMP404" },
    ]);
    expect(result.skipped.map((s) => s.row)).toEqual([2, 3]);
  });

  it("is leadership-only", async () => {
    actionEnv.session = sessionFor("LAB_ASSISTANT", { staffId: "staff-bio" });
    await expect(importLabs([{ row: 2, name: "X Lab", type: "Other" }])).rejects.toThrow("permission");
  });
});

describe("importEquipment", () => {
  const rows = [
    { row: 2, lab: "Biology Lab", item: "Microscope", quantity: "15", damaged: "1" },
    { row: 3, lab: "Physics Lab", item: "Ammeter", quantity: "10" },
  ];

  it("lets an in-charge import only for their own lab", async () => {
    actionEnv.session = sessionFor("LAB_ASSISTANT", { staffId: "staff-bio" });
    const result = await importEquipment(rows);
    expect(result).toMatchObject({ created: 1, updated: 0 });
    expect(result.skipped).toEqual([{ row: 3, reason: "You are not the in-charge of Physics Lab" }]);
  });

  it("updates an item already listed in that lab", async () => {
    actionEnv.session = sessionFor("PRINCIPAL");
    prisma().labEquipment.findMany.mockResolvedValue([{ id: "eq-1", labId: "lab-bio", name: "microscope", quantity: 10, damagedQuantity: 0 }]);
    const result = await importEquipment(rows);
    expect(result).toMatchObject({ created: 1, updated: 1, skipped: [] });
    expect(prisma().labEquipment.update.mock.calls[0][0].data).toMatchObject({ quantity: 15, damagedQuantity: 1 });
  });

  it("rejects more damaged than total", async () => {
    actionEnv.session = sessionFor("PRINCIPAL");
    const result = await importEquipment([{ row: 2, lab: "Biology Lab", item: "Slide", quantity: "2", damaged: "5" }]);
    expect(result.skipped[0].reason).toBe("Damaged can't be more than Quantity");
  });

  it("keeps the librarian out", async () => {
    actionEnv.session = sessionFor("LIBRARIAN", { staffId: "staff-bio" });
    await expect(importEquipment(rows)).rejects.toThrow("permission");
  });
});
