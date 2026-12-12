import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/guard", async () => (await import("../../test/action-mocks")).mockGuard());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import {
  createHoliday,
  createSchoolClasses,
  createSections,
  createSubject,
  deleteSchoolClass,
  deleteSection,
  deleteSubject,
  moveSchoolClass,
} from "./academic-structure";
import { deleteAcademicYear } from "./school";

const prisma = () => actionEnv.db.prisma;

beforeEach(() => {
  actionEnv.db.reset();
  actionEnv.session = sessionFor("SCHOOL_ADMIN");
});

describe("setup permissions", () => {
  it("refuses a teacher", async () => {
    actionEnv.session = sessionFor("TEACHER");
    await expect(deleteSubject("sub-1")).rejects.toThrow(/permission/);
    expect(prisma().subject.delete).not.toHaveBeenCalled();
  });
});

describe("createSubject", () => {
  it("refuses a department from another school", async () => {
    prisma().department.findFirst.mockResolvedValue(null);
    const result = await createSubject({ name: "Physics", code: "PHY", departmentId: "other-school-dept" });
    expect(result).toEqual({ error: "Department not found." });
    expect(prisma().department.findFirst).toHaveBeenCalledWith({ where: { id: "other-school-dept", schoolId: "school-1" } });
    expect(prisma().subject.create).not.toHaveBeenCalled();
  });
});

describe("deleteSubject", () => {
  beforeEach(() => {
    prisma().subject.findFirst.mockResolvedValue({ id: "sub-1", name: "Mathematics", code: "MATH" });
  });

  it("refuses while the subject is on the timetable or in exams", async () => {
    prisma().timetableSlot.count.mockResolvedValue(12);
    prisma().examSubject.count.mockResolvedValue(3);
    const result = await deleteSubject("sub-1");
    expect(result.error).toMatch(/12 timetable period\(s\), 3 exam paper\(s\)/);
    expect(prisma().subject.delete).not.toHaveBeenCalled();
  });

  it("deletes an unused subject", async () => {
    for (const m of ["timetableSlot", "homework", "examSubject", "syllabusUnit"] as const) prisma()[m].count.mockResolvedValue(0);
    const result = await deleteSubject("sub-1");
    expect(result.success).toBeTruthy();
    expect(prisma().subject.delete).toHaveBeenCalledWith({ where: { id: "sub-1" } });
  });
});

describe("deleteSchoolClass", () => {
  it("refuses when exam papers would cascade away marks, even with no students", async () => {
    prisma().schoolClass.findFirst.mockResolvedValue({ id: "c-1", name: "Class 5" });
    for (const m of ["student", "studentAttendance", "timetableSlot", "homework", "feeStructure", "syllabusUnit"] as const) {
      prisma()[m].count.mockResolvedValue(0);
    }
    prisma().examSubject.count.mockResolvedValue(4);
    const result = await deleteSchoolClass("c-1");
    expect(result.error).toMatch(/4 exam paper/);
    expect(prisma().schoolClass.delete).not.toHaveBeenCalled();
  });
});

describe("deleteSection", () => {
  it("refuses when attendance history exists", async () => {
    prisma().section.findFirst.mockResolvedValue({ id: "s-1", name: "A" });
    prisma().student.count.mockResolvedValue(0);
    prisma().studentAttendance.count.mockResolvedValue(200);
    prisma().timetableSlot.count.mockResolvedValue(0);
    prisma().homework.count.mockResolvedValue(0);
    const result = await deleteSection("s-1");
    expect(result.error).toMatch(/200 attendance record/);
    expect(prisma().section.delete).not.toHaveBeenCalled();
  });
});

describe("createSchoolClasses", () => {
  it("skips existing names and appends after the last class", async () => {
    prisma().schoolClass.findMany.mockResolvedValue([{ name: "Class 1", order: 0 }, { name: "Class 2", order: 4 }]);
    prisma().schoolClass.createManyAndReturn.mockImplementation(async ({ data }: { data: object[] }) => data.map((d, i) => ({ id: `n${i}`, ...d })));
    const result = await createSchoolClasses({ names: ["class 1", "Class 3", "Class 4"] });
    expect(prisma().schoolClass.createManyAndReturn).toHaveBeenCalledWith({
      data: [
        { schoolId: "school-1", name: "Class 3", order: 5 },
        { schoolId: "school-1", name: "Class 4", order: 6 },
      ],
    });
    expect(result.success).toBe("2 classes added.");
  });
});

describe("createSections", () => {
  it("adds only the new sections", async () => {
    prisma().schoolClass.findFirst.mockResolvedValue({ id: "c-1", name: "Class 5" });
    prisma().section.findMany.mockResolvedValue([{ name: "A" }]);
    prisma().section.createManyAndReturn.mockImplementation(async ({ data }: { data: object[] }) => data.map((d, i) => ({ id: `s${i}`, ...d })));
    const result = await createSections({ classId: "c-1", names: ["a", "B", "C"] });
    expect(prisma().section.createManyAndReturn).toHaveBeenCalledWith({
      data: [
        { schoolId: "school-1", classId: "c-1", name: "B" },
        { schoolId: "school-1", classId: "c-1", name: "C" },
      ],
    });
    expect(result.success).toBe("2 sections added.");
  });
});

describe("moveSchoolClass", () => {
  it("swaps with the neighbour and renumbers", async () => {
    prisma().schoolClass.findMany.mockResolvedValue([
      { id: "a", name: "LKG", order: 0 },
      { id: "b", name: "UKG", order: 0 },
      { id: "c", name: "Class 1", order: 2 },
    ]);
    await moveSchoolClass("c", "up");
    expect(prisma().schoolClass.update).toHaveBeenCalledWith({ where: { id: "b" }, data: { order: 2 } });
    expect(prisma().schoolClass.update).toHaveBeenCalledWith({ where: { id: "c" }, data: { order: 1 } });
    expect(prisma().schoolClass.update).toHaveBeenCalledTimes(2);
  });
});

describe("createHoliday", () => {
  it("stores one row per day of a break, linked to the session it falls in", async () => {
    prisma().academicYear.findMany.mockResolvedValue([
      { id: "y1", startDate: new Date("2026-04-01"), endDate: new Date("2027-03-31") },
    ]);
    prisma().holiday.createManyAndReturn.mockImplementation(async ({ data }: { data: object[] }) => data.map((d, i) => ({ id: `h${i}`, ...d })));
    const result = await createHoliday({ name: "Diwali break", date: new Date("2026-11-07"), endDate: new Date("2026-11-11") });
    const { data } = prisma().holiday.createManyAndReturn.mock.calls[0][0];
    expect(data).toHaveLength(5);
    expect(data.map((d: { date: Date }) => d.date.toISOString().slice(0, 10))).toEqual([
      "2026-11-07",
      "2026-11-08",
      "2026-11-09",
      "2026-11-10",
      "2026-11-11",
    ]);
    expect(data.every((d: { academicYearId: string }) => d.academicYearId === "y1")).toBe(true);
    expect(result.success).toBe("Diwali break added (5 days).");
  });
});

describe("deleteAcademicYear", () => {
  it("refuses the current session", async () => {
    prisma().academicYear.findFirst.mockResolvedValue({ id: "y1", name: "2026-2027", isActive: true });
    const result = await deleteAcademicYear("y1");
    expect(result.error).toMatch(/current session/);
    expect(prisma().academicYear.delete).not.toHaveBeenCalled();
  });

  it("refuses a year that fees already belong to", async () => {
    prisma().academicYear.findFirst.mockResolvedValue({ id: "y0", name: "2025-2026", isActive: false });
    prisma().feeStructure.count.mockResolvedValue(3);
    const result = await deleteAcademicYear("y0");
    expect(result.error).toMatch(/Can't delete/);
    expect(prisma().academicYear.delete).not.toHaveBeenCalled();
  });
});
