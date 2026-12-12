import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/guard", async () => {
  const mocks = await import("../../test/action-mocks");
  return { ...(await mocks.mockGuard()), assertAuthenticated: vi.fn(async () => mocks.actionEnv.session) };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { addEquipment, bookLab, cancelBooking, createLab } from "./labs";

const prisma = () => actionEnv.db.prisma;
const item = { name: "Microscope", quantity: "10", damagedQuantity: "1" };

beforeEach(() => {
  actionEnv.db.reset();
  prisma().lab.findFirst.mockResolvedValue({ id: "lab-bio", name: "Biology Lab", inChargeId: "staff-bio", isActive: true });
  prisma().labEquipment.create.mockResolvedValue({ id: "eq-1", name: "Microscope" });
});

describe("lab equipment", () => {
  it("lets the lab's own in-charge add equipment", async () => {
    actionEnv.session = sessionFor("LAB_ASSISTANT", { staffId: "staff-bio" });
    expect(await addEquipment("lab-bio", item)).toEqual({ success: "Item added." });
  });

  it("stops a lab assistant changing a lab they don't run", async () => {
    actionEnv.session = sessionFor("LAB_ASSISTANT", { staffId: "staff-physics" });
    expect(await addEquipment("lab-bio", item)).toEqual({ error: "Only this lab's in-charge or school leadership can change it." });
    expect(prisma().labEquipment.create).not.toHaveBeenCalled();
  });

  it("keeps the librarian out entirely", async () => {
    actionEnv.session = sessionFor("LIBRARIAN", { staffId: "staff-bio" });
    await expect(addEquipment("lab-bio", item)).rejects.toThrow("permission");
  });

  it("rejects more damaged items than exist", async () => {
    actionEnv.session = sessionFor("PRINCIPAL");
    expect(await addEquipment("lab-bio", { ...item, damagedQuantity: "11" })).toEqual({ error: "Damaged can't be more than the total quantity" });
  });
});

describe("labs", () => {
  it("only leadership can create a lab", async () => {
    actionEnv.session = sessionFor("LAB_ASSISTANT", { staffId: "staff-bio" });
    await expect(createLab({ name: "Chem Lab", type: "CHEMISTRY", isActive: "true" })).rejects.toThrow("permission");
  });
});

describe("bookings", () => {
  const slot = { date: "2099-01-05", startTime: "10:00", endTime: "11:00", purpose: "Practical" };

  it("refuses a clashing slot", async () => {
    actionEnv.session = sessionFor("TEACHER");
    prisma().labBooking.findMany.mockResolvedValue([{ startTime: "10:30", endTime: "11:30", section: null }]);
    expect(await bookLab("lab-bio", slot)).toEqual({ error: "Biology Lab is already booked 10:30–11:30." });
  });

  it("books a free slot", async () => {
    actionEnv.session = sessionFor("TEACHER");
    prisma().labBooking.findMany.mockResolvedValue([{ startTime: "09:00", endTime: "10:00", section: null }]);
    prisma().labBooking.create.mockResolvedValue({ id: "bk-1" });
    expect(await bookLab("lab-bio", slot)).toEqual({ success: "Lab booked." });
  });

  it("only lets the booker, the in-charge or leadership cancel", async () => {
    prisma().labBooking.findFirst.mockResolvedValue({
      id: "bk-1",
      labId: "lab-bio",
      bookedById: "someone-else",
      startTime: "10:00",
      endTime: "11:00",
      date: new Date("2099-01-05"),
      lab: { name: "Biology Lab", inChargeId: "staff-bio" },
    });
    actionEnv.session = sessionFor("TEACHER", { staffId: "staff-other" });
    expect((await cancelBooking("bk-1")).error).toMatch(/Only the person who booked/);
    actionEnv.session = sessionFor("LAB_ASSISTANT", { staffId: "staff-bio" });
    expect(await cancelBooking("bk-1")).toEqual({ success: "Booking cancelled." });
  });
});
