import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv, mockDb } from "../../test/action-mocks";
import { sessionFor, fakeAssertPermission } from "../../test/session";
vi.mock("@/lib/db", () => mockDb());
vi.mock("@/lib/auth/guard", () => ({ assertAuthenticated: vi.fn(async () => actionEnv.session), assertPermission: fakeAssertPermission(() => actionEnv.session) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit: vi.fn().mockResolvedValue({ ok: true }) }));
vi.mock("@/lib/family", () => ({ familyStudents: vi.fn().mockResolvedValue([{ id: "student-1" }]) }));
vi.mock("@/lib/notifications", () => ({ notifyGuardiansOfStudents: vi.fn(), notifyUsers: vi.fn() }));
import { notifyGuardiansOfStudents } from "@/lib/notifications";
import { notifyUsers } from "@/lib/notifications";
import { createPickupPass, verifyPickupPass, confirmPickup } from "./pickup";
const request = { studentId: "student-1", collectorName: "Meera Sharma", relation: "Mother", authorisationNote: "Verified guardian authorisation by phone" };
const found = { id: "pass-1", collectorName: "Meera Sharma", relation: "Mother", expiresAt: new Date(Date.now() + 60_000), student: { firstName: "Riya", lastName: "Sharma", admissionNumber: "A1", class: { name: "Class 6" }, section: { name: "A" } } };
describe("pickup safety and authorisation", () => {
  beforeEach(() => { actionEnv.db.reset(); actionEnv.session = sessionFor("SCHOOL_ADMIN"); vi.stubEnv("AUTH_SECRET", "pickup-unit-test-secret"); vi.mocked(notifyGuardiansOfStudents).mockClear(); vi.mocked(notifyUsers).mockClear(); });
  it("restricts parents to linked children", async () => { actionEnv.session = sessionFor("PARENT"); const result = await createPickupPass({ ...request, studentId: "someone-else" }); expect(result.error).toContain("own linked children"); expect(actionEnv.db.prisma.pickupPass.create).not.toHaveBeenCalled(); });
  it("requires a recorded guardian authorisation for office-issued passes", async () => { expect((await createPickupPass({ ...request, authorisationNote: "" })).error).toContain("guardian authorised"); });
  it("returns the code once and stores an HMAC, revoking earlier passes", async () => {
    actionEnv.db.prisma.student.findFirst.mockResolvedValue({ id: "student-1", firstName: "Riya", lastName: "Sharma" });
    actionEnv.db.prisma.pickupPass.create.mockResolvedValue({ id: "pass-1", collectorName: "Meera Sharma", relation: "Mother" });
    const result = await createPickupPass(request);
    expect(result.code).toMatch(/^\d{8}$/);
    const data = actionEnv.db.prisma.pickupPass.create.mock.calls[0][0].data;
    expect(data.codeHash).toMatch(/^[a-f0-9]{64}$/); expect(data.codeHash).not.toBe(result.code); expect(data.code).toBeUndefined();
    expect(actionEnv.db.prisma.pickupPass.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { schoolId: "school-1", studentId: "student-1", status: "PENDING" }, data: { status: "REVOKED" } }));
  });
  it("notifies pickup managers when a parent creates a pass", async () => {
    actionEnv.session = sessionFor("PARENT");
    actionEnv.db.prisma.student.findFirst.mockResolvedValue({ id: "student-1", firstName: "Riya", lastName: "Sharma" });
    actionEnv.db.prisma.pickupPass.create.mockResolvedValue({ id: "pass-1", collectorName: "Meera Sharma", relation: "Mother" });
    actionEnv.db.prisma.user.findMany.mockResolvedValue([{ id: "admin-1" }, { id: "principal-1" }]);
    const result = await createPickupPass(request);
    expect(result.success).toContain("Pickup authorised");
    expect(notifyUsers).toHaveBeenCalledWith(expect.objectContaining({
      category: "ALERT",
      title: "Pickup requested: Riya Sharma",
      userIds: ["admin-1", "principal-1"],
      relatedEntityType: "PickupPass",
      relatedEntityId: "pass-1",
      event: null,
    }));
  });
  it("does not let a parent verify codes at the gate", async () => { actionEnv.session = sessionFor("PARENT"); await expect(verifyPickupPass("12345678")).rejects.toThrow("permission"); });
  it("only finds live, active-student passes in the signed-in school", async () => { actionEnv.db.prisma.pickupPass.findFirst.mockResolvedValue(null); expect((await verifyPickupPass("12345678")).error).toContain("invalid"); expect(actionEnv.db.prisma.pickupPass.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ schoolId: "school-1", status: "PENDING", expiresAt: { gt: expect.any(Date) }, student: { status: "ACTIVE" } }) })); });
  it("never confirms handover without the identity check", async () => { expect((await confirmPickup("12345678", false)).error).toContain("identity"); expect(actionEnv.db.prisma.pickupPass.updateMany).not.toHaveBeenCalled(); });
  it("blocks a pass consumed or revoked between verification and confirmation", async () => { actionEnv.db.prisma.pickupPass.findFirst.mockResolvedValue(found); actionEnv.db.prisma.pickupPass.updateMany.mockResolvedValue({ count: 0 }); expect((await confirmPickup("12345678", true)).error).toContain("during verification"); expect(notifyGuardiansOfStudents).not.toHaveBeenCalled(); });
  it("records the staff member and consumes the pass before notifying parents", async () => {
    actionEnv.db.prisma.pickupPass.findFirst.mockResolvedValue(found); actionEnv.db.prisma.pickupPass.updateMany.mockResolvedValue({ count: 1 });
    actionEnv.db.prisma.pickupPass.findFirstOrThrow.mockResolvedValue({ ...found, studentId: "student-1" });
    expect((await confirmPickup("12345678", true)).success).toContain("cannot be accepted again");
    expect(actionEnv.db.prisma.pickupPass.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "COLLECTED", collectedAt: expect.any(Date), collectedById: "user-1" } }));
    expect(notifyGuardiansOfStudents).toHaveBeenCalledWith(expect.objectContaining({ event: "pickup", studentIds: ["student-1"], localization: expect.objectContaining({ key: "pickup" }) }));
    actionEnv.db.prisma.pickupPass.findFirst.mockResolvedValue(null);
    expect((await confirmPickup("12345678", true)).error).toContain("already used");
  });
});
