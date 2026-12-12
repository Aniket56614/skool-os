import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv, mockDb } from "../../../test/action-mocks";
vi.mock("@/lib/db", () => mockDb());
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/messaging/provider", () => ({ loadSender: vi.fn().mockResolvedValue({ provider: "console" }), messagingStatus: vi.fn().mockReturnValue({ whatsapp: true, sms: true, testOnly: true }), sendMessage: vi.fn() }));
import { notifyUsers } from "@/lib/notifications";
const localization = { key: "absence" as const, params: { studentName: "Riya Sharma", date: "9 Nov 2026" } };
const input = { schoolId: "school-1", userIds: ["parent-1"], category: "ATTENDANCE" as const, title: "Absence recorded", body: "Original attendance notice", localization, event: null };
describe("notification language integration", () => {
  beforeEach(() => {
    actionEnv.db.reset();
    actionEnv.db.prisma.notification.create.mockResolvedValue({ id: "notification-1" });
    actionEnv.db.prisma.user.findMany.mockResolvedValue([{ id: "parent-1", messageLanguage: "hi", phone: "+919800000001" }]);
    actionEnv.db.prisma.schoolMessaging.findUnique.mockResolvedValue({ approvedLanguages: ["en", "hi"], events: ["absence"], whatsappEnabled: true, smsEnabled: false, dailyLimit: 1000 });
    actionEnv.db.prisma.notificationDelivery.count.mockResolvedValue(0);
  });
  it("stores a translated in-app snapshot for an approved parent preference", async () => {
    await notifyUsers(input);
    const data = actionEnv.db.prisma.notification.create.mock.calls[0][0].data;
    expect(data.localization).toEqual(localization);
    expect(data.recipients.create[0]).toMatchObject({ userId: "parent-1", translatedTitle: "अनुपस्थिति दर्ज" });
    expect(data.recipients.create[0].translatedBody).toContain("Riya Sharma");
    expect(data.recipients.create[0].translatedBody).toContain("9 Nov 2026");
  });
  it("uses English when the school has not approved the chosen language", async () => {
    actionEnv.db.prisma.schoolMessaging.findUnique.mockResolvedValue({ approvedLanguages: ["en"] });
    await notifyUsers(input);
    expect(actionEnv.db.prisma.notification.create.mock.calls[0][0].data.recipients.create[0].translatedTitle).toBe("Absence recorded");
  });
  it("leaves notifications without template metadata unchanged", async () => {
    await notifyUsers({ ...input, localization: undefined });
    expect(actionEnv.db.prisma.notification.create.mock.calls[0][0].data.recipients.create).toEqual([{ userId: "parent-1" }]);
    expect(actionEnv.db.prisma.user.findMany).not.toHaveBeenCalled();
  });
  it("captures the approved language for the outside delivery queue", async () => {
    await notifyUsers({ ...input, event: "absence" });
    expect(actionEnv.db.prisma.notificationDelivery.createMany).toHaveBeenCalledWith({ data: [{ notificationId: "notification-1", channel: "WHATSAPP", userId: "parent-1", guardianId: null, toPhone: "+919800000001", language: "hi" }] });
  });
});
