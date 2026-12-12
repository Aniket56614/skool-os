import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";
import type { TtRefs } from "@/lib/timetable/sheet";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/guard", async () => (await import("../../test/action-mocks")).mockGuard());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const refs: TtRefs = {
  sections: [
    { id: "6a", className: "Class 6", name: "A" },
    { id: "7b", className: "Class 7", name: "B" },
  ],
  days: [
    { value: 1, label: "Monday" },
    { value: 2, label: "Tuesday" },
  ],
  periods: [
    { id: "p1", name: "P1", startTime: "08:00", endTime: "08:40", isBreak: false },
    { id: "p2", name: "P2", startTime: "08:40", endTime: "09:20", isBreak: false },
  ],
  subjects: [
    { id: "maths", name: "Maths", code: "MATH" },
    { id: "eng", name: "English", code: "ENG" },
  ],
  staff: [
    { id: "rahul", name: "Rahul Sharma", employeeId: "E1", subjectIds: ["maths"], teaching: true },
    { id: "priya", name: "Priya Verma", employeeId: "E2", subjectIds: ["eng"], teaching: true },
  ],
  rooms: [],
  plans: [],
};
vi.mock("@/lib/timetable/refs", () => ({ loadTimetableRefs: vi.fn(async () => refs) }));

import { importTimetable, previewTimetableImport } from "./timetable-import";

const prisma = () => actionEnv.db.prisma;
const sixA = {
  name: "Class 6-A",
  rows: [
    ["Class 6-A", "Monday", "Tuesday"],
    ["P1", "Maths", "English"],
    ["P2", "Maths / Rahul Sharma", "English / Priya Verma"],
  ],
};

beforeEach(() => {
  actionEnv.db.reset();
  actionEnv.session = sessionFor("SCHOOL_ADMIN");
  prisma().school.findUnique.mockResolvedValue({ currentAcademicYearId: "y1" });
});

describe("previewTimetableImport", () => {
  it("counts what will be imported and flags clashes with other sections already in the timetable", async () => {
    // Rahul already teaches 7-B on Monday P1.
    prisma().timetableSlot.findMany.mockResolvedValue([{ id: "x", sectionId: "7b", dayOfWeek: 1, periodId: "p1", staffId: "rahul", roomId: null }]);
    const res = await previewTimetableImport({ sheets: [sixA], mode: "replace" });

    expect(res.sections).toEqual([{ sectionId: "6a", label: "Class 6-A", sheet: "Class 6-A", periods: 3, replacing: 0, errors: 1 }]);
    expect(res.problems).toEqual([{ sheet: "Class 6-A", cell: "B2", message: "Teacher already teaches Class 7-B on Monday P1.", level: "error" }]);
    expect(prisma().timetableSlot.createMany).not.toHaveBeenCalled();
  });

  it("in fill mode keeps periods that are already set", async () => {
    prisma().timetableSlot.findMany.mockResolvedValue([{ id: "x", sectionId: "6a", dayOfWeek: 2, periodId: "p2", staffId: "priya", roomId: null }]);
    const res = await previewTimetableImport({ sheets: [sixA], mode: "fill" });
    expect(res.sections[0].periods).toBe(3);
    expect(res.problems).toEqual([{ sheet: "Class 6-A", cell: "C3", message: "Tuesday P2 already has a period; kept the existing one.", level: "warning" }]);
  });
});

describe("importTimetable", () => {
  it("replaces the section, inserts the periods and builds the teaching plan from them", async () => {
    prisma().timetableSlot.findMany
      .mockResolvedValueOnce([{ id: "old", sectionId: "6a", dayOfWeek: 1, periodId: "p1", staffId: "priya", roomId: null }]) // analyze: existing
      .mockResolvedValueOnce([]) // slots being replaced (audit)
      .mockResolvedValueOnce([]) // created rows read back (audit)
      .mockResolvedValueOnce([
        { sectionId: "6a", subjectId: "maths", staffId: "rahul" },
        { sectionId: "6a", subjectId: "maths", staffId: "rahul" },
        { sectionId: "6a", subjectId: "eng", staffId: "priya" },
        { sectionId: "6a", subjectId: "eng", staffId: "priya" },
      ]); // final slots for the plan
    prisma().sectionSubjectPlan.create.mockImplementation(async ({ data }: { data: object }) => ({ id: "plan", ...data }));

    const res = await importTimetable({ sheets: [sixA], mode: "replace" });

    expect(res.success).toBe("Imported 4 periods into 1 section.");
    expect(res.planRows).toBe(2);
    const rows = prisma().timetableSlot.createMany.mock.calls[0][0].data;
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({ sectionId: "6a", dayOfWeek: 1, periodId: "p1", subjectId: "maths", staffId: "rahul" });
    expect(prisma().sectionSubjectPlan.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ sectionId: "6a", subjectId: "maths", staffId: "rahul", periodsPerWeek: 2 }),
    });
  });

  it("refuses a file with nothing usable", async () => {
    const res = await importTimetable({ sheets: [{ name: "Sheet1", rows: [["hello"]] }], mode: "replace" });
    expect(res.error).toBe("Nothing to import: fix the problems listed and try again.");
  });
});
