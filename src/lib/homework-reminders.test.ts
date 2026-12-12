import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/notifications", () => ({
  notifyUsers: vi.fn(),
  guardianUserIdsForStudents: vi.fn().mockResolvedValue(["guardian-user-1"]),
}));

import { notifyUsers } from "@/lib/notifications";
import { runHomeworkReminders } from "./homework-reminders";

const prisma = () => actionEnv.db.prisma;
// 18:00 IST on 13 Oct, so "tomorrow" is the 14th.
const now = new Date("2026-10-13T12:30:00Z");
const dueTomorrow = { id: "hw-1", sectionId: "sec-1", title: "Fractions", subject: { name: "Maths" } };

beforeEach(() => {
  vi.mocked(notifyUsers).mockClear();
  actionEnv.db.reset();
});

describe("runHomeworkReminders", () => {
  it("reminds pending students and their guardians about homework due tomorrow, once", async () => {
    prisma().homework.findMany.mockResolvedValue([dueTomorrow]);
    prisma().student.findMany.mockResolvedValue([{ id: "stu-1", userId: "student-user-1" }]);

    const result = await runHomeworkReminders("school-1", now);

    expect(prisma().homework.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { schoolId: "school-1", dueDate: new Date("2026-10-14T00:00:00Z"), reminderSentAt: null } })
    );
    expect(notifyUsers).toHaveBeenCalledWith(expect.objectContaining({ userIds: ["student-user-1", "guardian-user-1"] }));
    expect(prisma().homework.update).toHaveBeenCalledWith({ where: { id: "hw-1" }, data: { reminderSentAt: now } });
    expect(result).toEqual({ homework: 1, notified: 2 });
  });

  it("marks homework as reminded without notifying anyone when everyone has handed in", async () => {
    prisma().homework.findMany.mockResolvedValue([dueTomorrow]);
    await runHomeworkReminders("school-1", now);
    expect(notifyUsers).not.toHaveBeenCalled();
    expect(prisma().homework.update).toHaveBeenCalled();
  });
});
