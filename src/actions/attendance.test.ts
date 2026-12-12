import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/guard", async () => (await import("../../test/action-mocks")).mockGuard());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ notifyGuardiansOfStudents: vi.fn() }));
vi.mock("@/lib/alerts/engine", () => ({ handleAbsencesRecorded: vi.fn().mockResolvedValue(undefined) }));

import { notifyGuardiansOfStudents } from "@/lib/notifications";
import { handleAbsencesRecorded } from "@/lib/alerts/engine";
import { importStaffAttendance, importStudentAttendance, markStaffAttendance, markStudentAttendance } from "./attendance";

const prisma = () => actionEnv.db.prisma;
const NOW = new Date("2026-09-27T09:00:00Z");

beforeEach(() => {
  actionEnv.db.reset();
  vi.mocked(notifyGuardiansOfStudents).mockClear();
  vi.mocked(handleAbsencesRecorded).mockClear();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  actionEnv.session = sessionFor("TEACHER");
  prisma().section.findFirst.mockResolvedValue({ id: "sec-1", classTeacherId: "staff-1" });
  prisma().student.findMany.mockResolvedValue([{ id: "s1" }, { id: "s2" }]);
});

afterEach(() => {
  vi.useRealTimers();
});

const register = (date: string, entries = [
  { studentId: "s1", status: "PRESENT" as const },
  { studentId: "s2", status: "ABSENT" as const },
]) => ({ sectionId: "sec-1", date: new Date(date), entries });

const upserts = () => prisma().studentAttendance.upsert.mock.calls.map((c: [{ where: { studentId_date: object }; create: object }]) => c[0]);

describe("markStudentAttendance", () => {
  it("saves each student's status against the date only", async () => {
    expect(await markStudentAttendance(register("2026-09-27T15:45:00Z"))).toEqual({ success: "Attendance saved." });
    expect(upserts()).toHaveLength(2);
    expect(upserts()[1]).toMatchObject({
      where: { studentId_date: { studentId: "s2", date: new Date("2026-09-27T00:00:00Z") } },
      create: { schoolId: "school-1", sectionId: "sec-1", status: "ABSENT", markedById: "user-1" },
    });
  });

  it("lets a teacher correct yesterday's register", async () => {
    expect(await markStudentAttendance(register("2026-09-26"))).toEqual({ success: "Attendance saved." });
  });

  it.each(["2026-09-25", "2026-09-28"])("stops a teacher editing %s (outside today/yesterday)", async (date) => {
    expect(await markStudentAttendance(register(date))).toEqual({ error: "You can only mark or edit attendance for today or yesterday." });
    expect(prisma().$transaction).not.toHaveBeenCalled();
  });

  it("lets a teacher edit a saved register by default", async () => {
    prisma().school.findUnique.mockResolvedValue({ teachersCanEditAttendance: true });
    prisma().studentAttendance.findFirst.mockResolvedValue({ id: "att-1" });

    expect(await markStudentAttendance(register("2026-09-27"))).toEqual({ success: "Attendance saved." });
  });

  it("stops a teacher editing a saved register once the admin revokes edits", async () => {
    prisma().school.findUnique.mockResolvedValue({ teachersCanEditAttendance: false });
    prisma().studentAttendance.findFirst.mockResolvedValue({ id: "att-1" });

    expect(await markStudentAttendance(register("2026-09-27"))).toEqual({
      error: "Attendance for this class is already saved. Ask your school admin to make changes.",
    });
    expect(prisma().$transaction).not.toHaveBeenCalled();
  });

  it("still lets a teacher save the first register of the day when edits are revoked", async () => {
    prisma().school.findUnique.mockResolvedValue({ teachersCanEditAttendance: false });

    expect(await markStudentAttendance(register("2026-09-27"))).toEqual({ success: "Attendance saved." });
  });

  it("lets a school admin edit a saved register when teacher edits are revoked", async () => {
    actionEnv.session = sessionFor("SCHOOL_ADMIN");
    prisma().school.findUnique.mockResolvedValue({ teachersCanEditAttendance: false });
    prisma().studentAttendance.findFirst.mockResolvedValue({ id: "att-1" });

    expect(await markStudentAttendance(register("2026-09-27"))).toEqual({ success: "Attendance saved." });
  });

  it("lets a school admin edit any date", async () => {
    actionEnv.session = sessionFor("SCHOOL_ADMIN");
    expect(await markStudentAttendance(register("2026-06-01"))).toEqual({ success: "Attendance saved." });
  });

  it("stops a teacher marking a section they are not class teacher of", async () => {
    prisma().section.findFirst.mockResolvedValue({ id: "sec-1", classTeacherId: "someone-else" });

    expect(await markStudentAttendance(register("2026-09-27"))).toEqual({ error: "You can only mark attendance for your own class." });
    expect(prisma().studentAttendance.upsert).not.toHaveBeenCalled();
  });

  it("ignores students who are not in the section", async () => {
    prisma().student.findMany.mockResolvedValue([{ id: "s1" }]);

    await markStudentAttendance(register("2026-09-27"));

    expect(prisma().student.findMany).toHaveBeenCalledWith({
      where: { id: { in: ["s1", "s2"] }, sectionId: "sec-1", schoolId: "school-1" },
      select: { id: true, firstName: true, lastName: true },
    });
    expect(upserts().map((u: { where: { studentId_date: { studentId: string } } }) => u.where.studentId_date.studentId)).toEqual(["s1"]);
    expect(notifyGuardiansOfStudents).not.toHaveBeenCalled();
  });

  it("notifies guardians of absent students only and raises absence alerts", async () => {
    await markStudentAttendance(register("2026-09-27"));

    expect(notifyGuardiansOfStudents).toHaveBeenCalledTimes(1);
    expect(notifyGuardiansOfStudents).toHaveBeenCalledWith(expect.objectContaining({ category: "ATTENDANCE", studentIds: ["s2"] }));
    expect(handleAbsencesRecorded).toHaveBeenCalledWith("school-1", ["s2"]);
  });

  it("still reports success if the absence alert follow-up fails", async () => {
    vi.mocked(handleAbsencesRecorded).mockRejectedValueOnce(new Error("alerts down"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await markStudentAttendance(register("2026-09-27"))).toEqual({ success: "Attendance saved." });
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("does not let a teacher mark attendance in another school's section", async () => {
    prisma().section.findFirst.mockResolvedValue(null);
    expect(await markStudentAttendance(register("2026-09-27"))).toEqual({ error: "Section not found." });
    expect(prisma().section.findFirst).toHaveBeenCalledWith({ where: { id: "sec-1", schoolId: "school-1" } });
  });

  it.each(["ACCOUNTANT", "PARENT", "STUDENT"] as const)("is forbidden for a %s", async (role) => {
    actionEnv.session = sessionFor(role);
    await expect(markStudentAttendance(register("2026-09-27"))).rejects.toThrow("permission");
  });
});

describe("markStaffAttendance", () => {
  it("saves only staff from the caller's school", async () => {
    actionEnv.session = sessionFor("SCHOOL_ADMIN");
    prisma().staff.findMany.mockResolvedValue([{ id: "t1" }]);

    await markStaffAttendance({
      date: new Date("2026-09-27"),
      entries: [
        { staffId: "t1", status: "PRESENT" },
        { staffId: "other-school", status: "ABSENT" },
      ],
    });

    const calls = prisma().staffAttendance.upsert.mock.calls;
    expect(calls).toHaveLength(1);
    expect(calls[0][0].create).toMatchObject({ staffId: "t1", schoolId: "school-1", date: new Date("2026-09-27T00:00:00Z") });
  });

  it("lets anyone who can mark save the day's first register", async () => {
    actionEnv.session = sessionFor("HR_ADMIN");
    prisma().staff.findMany.mockResolvedValue([{ id: "t1" }]);

    expect(await markStaffAttendance({ date: new Date("2026-09-27"), entries: [{ staffId: "t1", status: "PRESENT" }] })).toEqual({
      success: "Attendance saved.",
    });
  });

  it.each(["HR_ADMIN", "PRINCIPAL"] as const)("stops %s editing a saved register", async (role) => {
    actionEnv.session = sessionFor(role);
    prisma().staffAttendance.findFirst.mockResolvedValue({ id: "att-1" });

    expect(await markStaffAttendance({ date: new Date("2026-09-27"), entries: [{ staffId: "t1", status: "ABSENT" }] })).toEqual({
      error: "Staff attendance for this day is already saved. Only the school admin can change it.",
    });
    expect(prisma().$transaction).not.toHaveBeenCalled();
  });

  it("lets the school admin edit a saved register", async () => {
    actionEnv.session = sessionFor("SCHOOL_ADMIN");
    prisma().staffAttendance.findFirst.mockResolvedValue({ id: "att-1" });
    prisma().staff.findMany.mockResolvedValue([{ id: "t1" }]);

    expect(await markStaffAttendance({ date: new Date("2026-09-27"), entries: [{ staffId: "t1", status: "ABSENT" }] })).toEqual({
      success: "Attendance saved.",
    });
  });
});

describe("importStaffAttendance", () => {
  it("skips days already saved unless the importer is the school admin", async () => {
    actionEnv.session = sessionFor("HR_ADMIN");
    prisma().staff.findMany.mockResolvedValueOnce([{ id: "t1", employeeId: "EMP1" }]).mockResolvedValue([]);
    prisma().staffAttendance.findMany.mockResolvedValue([{ date: new Date("2026-09-01T00:00:00Z") }]);

    const result = await importStaffAttendance([
      { row: 2, key: "EMP1", date: "01-09-2026", status: "P" },
      { row: 3, key: "EMP1", date: "02-09-2026", status: "A" },
    ]);

    expect(result.imported).toBe(1);
    expect(result.skipped).toEqual([{ row: 2, reason: "1/9/2026 is already saved; only the school admin can change it" }]);
  });
});

describe("importStudentAttendance", () => {
  beforeEach(() => {
    actionEnv.session = sessionFor("SCHOOL_ADMIN");
    prisma().student.findMany.mockResolvedValue([
      { id: "s1", admissionNumber: "ADM001", sectionId: "sec-1" },
      { id: "s2", admissionNumber: "ADM002", sectionId: "sec-2" },
    ]);
  });

  it("replaces each day's records and lets a later row for the same day win", async () => {
    const result = await importStudentAttendance([
      { row: 2, key: "adm001", date: "01-09-2026", status: "P" },
      { row: 3, key: "ADM002", date: "01-09-2026", status: "A" },
      { row: 4, key: "ADM001", date: "01-09-2026", status: "LV", remarks: "  corrected  " },
    ]);

    expect(result).toEqual({ imported: 2, skipped: [] });
    const day = new Date("2026-09-01T00:00:00Z");
    expect(prisma().studentAttendance.deleteMany).toHaveBeenCalledWith({
      where: { schoolId: "school-1", date: day, studentId: { in: ["s1", "s2"] } },
    });
    expect(prisma().studentAttendance.createMany.mock.calls[0][0].data).toEqual([
      expect.objectContaining({ studentId: "s1", sectionId: "sec-1", status: "LEAVE", remarks: "corrected", date: day }),
      expect.objectContaining({ studentId: "s2", sectionId: "sec-2", status: "ABSENT", date: day }),
    ]);
  });

  it("skips unknown students, bad dates, future dates and ambiguous codes", async () => {
    const result = await importStudentAttendance([
      { row: 2, key: "NOPE", date: "01-09-2026", status: "P" },
      { row: 3, key: "ADM001", date: "31-09-2026", status: "P" },
      { row: 4, key: "ADM001", date: "28-09-2026", status: "P" },
      { row: 5, key: "ADM001", date: "01-09-2026", status: "L" },
    ]);

    expect(result.imported).toBe(0);
    expect(result.skipped.map((s) => s.row)).toEqual([2, 3, 4, 5]);
    expect(result.skipped[2].reason).toMatch(/future/);
  });

  it("never notifies guardians about historical absences", async () => {
    await importStudentAttendance([{ row: 2, key: "ADM001", date: "01-09-2026", status: "A" }]);
    expect(notifyGuardiansOfStudents).not.toHaveBeenCalled();
    expect(handleAbsencesRecorded).not.toHaveBeenCalled();
  });

  it("is admin-only: teachers cannot back-fill attendance", async () => {
    actionEnv.session = sessionFor("TEACHER");
    await expect(importStudentAttendance([])).rejects.toThrow("Only school admins can import past attendance.");
  });
});
