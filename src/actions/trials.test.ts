import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/guard", async () => (await import("../../test/action-mocks")).mockGuard());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ clientIp: vi.fn(async () => "1.2.3.4"), consumeRateLimit: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/platform-notify", () => ({ notifySuperAdmins: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }));
vi.mock("@/lib/school-provisioning", () => ({ provisionSchool: vi.fn() }));

import { notifySuperAdmins } from "@/lib/platform-notify";
import { submitTrialRequest } from "./trials";

const prisma = () => actionEnv.db.prisma;
const base = { schoolName: "Sunrise Public School", contactName: "Asha Rao", email: "asha@sunrise.edu.in", phone: "9876543210", studentCount: 400 };

beforeEach(() => {
  actionEnv.db.reset();
  prisma().trialRequest.findFirst.mockResolvedValue(null);
  vi.mocked(notifySuperAdmins).mockClear();
});

describe("submitTrialRequest", () => {
  it("saves a trial request as before", async () => {
    const res = await submitTrialRequest({ ...base, message: "We have two campuses" });
    expect(res.success).toBe("Thanks! We'll be in touch within one working day.");
    expect(prisma().trialRequest.create.mock.calls[0][0].data.message).toBe("We have two campuses");
    expect(vi.mocked(notifySuperAdmins).mock.calls[0][0].title).toBe("Sunrise Public School wants a free trial");
  });

  it("marks a demo request in the message and says so to admins and the visitor", async () => {
    const res = await submitTrialRequest({ ...base, kind: "demo", message: "Mornings work best" });
    expect(res.success).toMatch(/set a time for your demo/);
    expect(prisma().trialRequest.create.mock.calls[0][0].data.message).toBe("Demo request: Mornings work best");
    expect(vi.mocked(notifySuperAdmins).mock.calls[0][0].title).toBe("Sunrise Public School wants a demo");
  });

  it("marks a demo request even without a message", async () => {
    await submitTrialRequest({ ...base, kind: "demo" });
    expect(prisma().trialRequest.create.mock.calls[0][0].data.message).toBe("Demo request");
  });

  it("rejects an unknown kind", async () => {
    const res = await submitTrialRequest({ ...base, kind: "sales" as "demo" });
    expect(res.error).toBeTruthy();
    expect(prisma().trialRequest.create).not.toHaveBeenCalled();
  });
});
