import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/guard", async () => (await import("../../test/action-mocks")).mockGuard());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { autoFill, copyDay, saveSectionPlan } from "./timetable-tools";

const prisma = () => actionEnv.db.prisma;
const section = { id: "6a", name: "A", class: { name: "Class 6" } };

beforeEach(() => {
  actionEnv.db.reset();
  actionEnv.session = sessionFor("SCHOOL_ADMIN");
  prisma().school.findUnique.mockResolvedValue({ currentAcademicYearId: "y1", workingDays: [1, 2] });
  prisma().section.findFirst.mockResolvedValue(section);
});

describe("saveSectionPlan", () => {
  it("refuses a plan bigger than the week", async () => {
    prisma().subject.findMany.mockResolvedValue([{ id: "maths", name: "Maths" }]);
    prisma().staff.findMany.mockResolvedValue([{ id: "rahul" }]);
    prisma().timetablePeriod.count.mockResolvedValue(3); // 3 periods × 2 days = 6
    const res = await saveSectionPlan({ sectionId: "6a", rows: [{ subjectId: "maths", staffId: "rahul", periodsPerWeek: 7 }] });
    expect(res).toEqual({ error: "The plan needs 7 periods but the week only has 6. Reduce some subjects." });
  });

  it("only accepts teaching staff", async () => {
    prisma().subject.findMany.mockResolvedValue([{ id: "maths", name: "Maths" }]);
    prisma().staff.findMany.mockResolvedValue([]); // the driver isn't teaching staff
    const res = await saveSectionPlan({ sectionId: "6a", rows: [{ subjectId: "maths", staffId: "driver", periodsPerWeek: 2 }] });
    expect(res.error).toBe("Only teaching staff can be put in the plan.");
  });

  it("creates, updates and removes rows, and audits each change", async () => {
    prisma().subject.findMany.mockResolvedValue([
      { id: "maths", name: "Maths" },
      { id: "eng", name: "English" },
    ]);
    prisma().staff.findMany.mockResolvedValue([{ id: "rahul" }, { id: "priya" }]);
    prisma().timetablePeriod.count.mockResolvedValue(8);
    prisma().sectionSubjectPlan.findMany.mockResolvedValue([
      { id: "p1", subjectId: "maths", staffId: "rahul", periodsPerWeek: 5 },
      { id: "p2", subjectId: "art", staffId: null, periodsPerWeek: 2 },
    ]);
    prisma().sectionSubjectPlan.update.mockResolvedValue({ id: "p1", subjectId: "maths", staffId: "rahul", periodsPerWeek: 6 });
    prisma().sectionSubjectPlan.create.mockResolvedValue({ id: "p3" });

    const res = await saveSectionPlan({
      sectionId: "6a",
      rows: [
        { subjectId: "maths", staffId: "rahul", periodsPerWeek: 6 },
        { subjectId: "eng", staffId: "priya", periodsPerWeek: 5 },
      ],
    });

    expect(res.success).toBe("Plan saved for Class 6-A.");
    expect(prisma().sectionSubjectPlan.delete).toHaveBeenCalledWith({ where: { id: "p2" } });
    expect(prisma().sectionSubjectPlan.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { staffId: "rahul", periodsPerWeek: 6 } });
    expect(prisma().sectionSubjectPlan.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ subjectId: "eng", staffId: "priya", periodsPerWeek: 5, academicYearId: "y1" }),
    });
    expect(prisma().auditLog.createMany.mock.calls[0][0].data).toHaveLength(3);
  });
});

describe("copyDay", () => {
  it("copies Monday onto Tuesday but skips a period whose teacher is busy elsewhere", async () => {
    const period = (id: string) => ({ id, name: id.toUpperCase() });
    prisma().timetableSlot.findMany
      // Monday's slots in 6-A
      .mockResolvedValueOnce([
        { id: "s1", dayOfWeek: 1, periodId: "p1", subjectId: "maths", staffId: "rahul", roomId: null, period: period("p1"), section },
        { id: "s2", dayOfWeek: 1, periodId: "p2", subjectId: "eng", staffId: "priya", roomId: null, period: period("p2"), section },
      ])
      // other sections: Priya teaches 7-B on Tuesday P2
      .mockResolvedValueOnce([{ staffId: "priya", dayOfWeek: 2, periodId: "p2", roomId: null, section: { name: "B", class: { name: "Class 7" } } }])
      // Tuesday slots being replaced
      .mockResolvedValueOnce([]);
    prisma().timetableSlot.create.mockImplementation(async ({ data }: { data: object }) => ({ id: "new", ...data, period: period("p1"), section }));

    const res = await copyDay({ sectionId: "6a", fromDay: 1, toDays: [2] });

    expect(res.success).toBe("Copied 1 period to Tuesday.");
    expect(res.skipped).toEqual(["Tuesday P2: teacher is with Class 7-B"]);
    expect(prisma().timetableSlot.create).toHaveBeenCalledTimes(1);
    expect(prisma().timetableSlot.create.mock.calls[0][0].data).toMatchObject({ dayOfWeek: 2, periodId: "p1", staffId: "rahul" });
  });
});

describe("autoFill", () => {
  it("fills a section from its plan in one bulk insert", async () => {
    prisma().sectionSubjectPlan.findMany.mockResolvedValue([
      { sectionId: "6a", subjectId: "maths", staffId: "rahul", periodsPerWeek: 2, subject: { name: "Maths" }, section },
      { sectionId: "6a", subjectId: "eng", staffId: "priya", periodsPerWeek: 2, subject: { name: "English" }, section },
    ]);
    prisma().timetablePeriod.findMany.mockResolvedValue([{ id: "p1" }, { id: "p2" }]);
    prisma().timetableSlot.findMany.mockResolvedValue([]);

    const res = await autoFill({ sectionIds: ["6a"], mode: "fill" });

    expect(res.placed).toBe(4);
    expect(res.skipped).toEqual([]);
    const rows = prisma().timetableSlot.createMany.mock.calls[0][0].data as { dayOfWeek: number; periodId: string }[];
    expect(rows).toHaveLength(4);
    expect(new Set(rows.map((r) => `${r.dayOfWeek}|${r.periodId}`)).size).toBe(4);
  });

  it("asks for a plan first", async () => {
    prisma().timetablePeriod.findMany.mockResolvedValue([{ id: "p1" }]);
    expect(await autoFill({ sectionIds: [], mode: "fill" })).toEqual({ error: "Add a teaching plan first: which subjects, teachers and periods per week." });
  });
});
