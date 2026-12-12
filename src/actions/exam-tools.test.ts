import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/guard", async () => (await import("../../test/action-mocks")).mockGuard());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ notifyGuardiansOfStudents: vi.fn(), notifyUsers: vi.fn() }));

import { notifyUsers } from "@/lib/notifications";
import {
  duplicateExam,
  enterExamMarks,
  remindMarkers,
  saveExamRemarks,
  saveFinalResultScheme,
  saveGradingPolicy,
  scheduleExamPapers,
} from "./exams";

const prisma = () => actionEnv.db.prisma;

beforeEach(() => {
  actionEnv.db.reset();
  vi.mocked(notifyUsers).mockClear();
  actionEnv.session = sessionFor("SCHOOL_ADMIN");
});

describe("scheduleExamPapers", () => {
  const paper = (id: string, examDate: string | null) => ({
    id,
    examDate: examDate ? new Date(`${examDate}T00:00:00Z`) : null,
    startTime: "09:00",
    endTime: "12:00",
    class: { name: "Class 8" },
    subject: { name: id },
  });

  it("writes only the papers that changed", async () => {
    prisma().exam.findFirst.mockResolvedValue({ id: "exam-1", name: "Half Yearly", status: "DRAFT", subjects: [paper("maths", "2026-11-02"), paper("eng", null)] });
    const result = await scheduleExamPapers("exam-1", {
      papers: [
        { id: "maths", examDate: "2026-11-02", startTime: "09:00", endTime: "12:00" },
        { id: "eng", examDate: "2026-11-03", startTime: "09:00", endTime: "12:00" },
      ],
    });
    expect(result).toEqual({ success: "Saved 1 paper." });
    expect(prisma().examSubject.update).toHaveBeenCalledTimes(1);
    expect(prisma().examSubject.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "eng" } }));
  });

  it("rejects a paper from another exam", async () => {
    prisma().exam.findFirst.mockResolvedValue({ id: "exam-1", name: "Half Yearly", status: "DRAFT", subjects: [paper("maths", null)] });
    const result = await scheduleExamPapers("exam-1", { papers: [{ id: "other", examDate: "2026-11-02" }] });
    expect(result.error).toMatch(/no longer belongs/);
    expect(prisma().examSubject.update).not.toHaveBeenCalled();
  });

  it("is forbidden for a teacher", async () => {
    actionEnv.session = sessionFor("TEACHER");
    await expect(scheduleExamPapers("exam-1", { papers: [{ id: "maths", examDate: null }] })).rejects.toThrow("permission");
  });
});

describe("enterExamMarks — exempt and practical", () => {
  const split = { id: "es-1", examId: "exam-1", classId: "c1", subjectId: "sci", maxMarks: 100, practicalMaxMarks: 30, exam: { name: "Annual", status: "ONGOING" }, subject: { name: "Science" } };

  beforeEach(() => {
    prisma().examSubject.findFirst.mockResolvedValue(split);
    prisma().student.findMany.mockResolvedValue([
      { id: "s1", firstName: "Asha", lastName: "Rao" },
      { id: "s2", firstName: "Vikram", lastName: "Shah" },
    ]);
  });
  const upserts = () => prisma().examMark.upsert.mock.calls.map((c: [{ update: object }]) => c[0].update);

  it("stores the total with its practical share, and exempt with no marks", async () => {
    const result = await enterExamMarks({
      examSubjectId: "es-1",
      entries: [
        { studentId: "s1", marksObtained: 80, practicalMarks: 25, isAbsent: false },
        { studentId: "s2", marksObtained: 40, isAbsent: false, isExempt: true },
      ],
    });
    expect(result).toEqual({ success: "Marks saved." });
    expect(upserts()[0]).toMatchObject({ marksObtained: 80, practicalMarks: 25, isExempt: false });
    expect(upserts()[1]).toMatchObject({ marksObtained: null, practicalMarks: null, isAbsent: false, isExempt: true });
  });

  it("rejects practical marks over the practical maximum", async () => {
    const result = await enterExamMarks({ examSubjectId: "es-1", entries: [{ studentId: "s1", marksObtained: 60, practicalMarks: 35, isAbsent: false }] });
    expect(result.error).toMatch(/Practical marks for Asha Rao exceed the maximum of 30/);
  });

  it("rejects theory over its share", async () => {
    const result = await enterExamMarks({ examSubjectId: "es-1", entries: [{ studentId: "s1", marksObtained: 95, practicalMarks: 20, isAbsent: false }] });
    expect(result.error).toMatch(/Theory marks for Asha Rao exceed the maximum of 70/);
  });
});

describe("remindMarkers", () => {
  it("notifies each teacher who owes marks about their own papers", async () => {
    prisma().exam.findFirst.mockResolvedValue({ id: "exam-1", name: "Half Yearly" });
    prisma().examSubject.findMany.mockResolvedValue([
      { id: "p1", classId: "c1", subjectId: "maths", class: { name: "Class 8" }, subject: { name: "Maths" }, _count: { marks: 10 } },
      { id: "p2", classId: "c1", subjectId: "eng", class: { name: "Class 8" }, subject: { name: "English" }, _count: { marks: 30 } },
    ]);
    prisma().student.groupBy.mockResolvedValue([{ classId: "c1", _count: { _all: 30 } }]);
    prisma().timetableSlot.findMany.mockResolvedValue([
      { staffId: "t-maths", subjectId: "maths", section: { classId: "c1" } },
      { staffId: "t-eng", subjectId: "eng", section: { classId: "c1" } },
    ]);
    prisma().staff.findMany.mockResolvedValue([{ id: "t-maths", userId: "u-maths", firstName: "Ravi", lastName: "Kumar" }]);

    expect(await remindMarkers("exam-1")).toEqual({ success: "Reminder sent to Ravi Kumar." });
    expect(notifyUsers).toHaveBeenCalledTimes(1);
    expect(notifyUsers).toHaveBeenCalledWith(expect.objectContaining({ userIds: ["u-maths"], body: expect.stringContaining("Class 8 Maths (20)") }));
  });

  it("falls back to the class teacher when nobody teaches the subject", async () => {
    prisma().exam.findFirst.mockResolvedValue({ id: "exam-1", name: "Half Yearly" });
    prisma().examSubject.findMany.mockResolvedValue([{ id: "p1", classId: "c1", subjectId: "art", class: { name: "Class 3" }, subject: { name: "Art" }, _count: { marks: 0 } }]);
    prisma().student.groupBy.mockResolvedValue([{ classId: "c1", _count: { _all: 5 } }]);
    prisma().section.findMany.mockResolvedValue([{ classId: "c1", classTeacherId: "ct" }]);
    prisma().staff.findMany.mockResolvedValue([{ id: "ct", userId: "u-ct", firstName: "Neha", lastName: "Joshi" }]);

    await remindMarkers("exam-1");
    expect(notifyUsers).toHaveBeenCalledWith(expect.objectContaining({ userIds: ["u-ct"] }));
  });
});

describe("saveExamRemarks", () => {
  beforeEach(() => {
    prisma().exam.findFirst.mockResolvedValue({ id: "exam-1", name: "Half Yearly" });
    prisma().student.findMany.mockResolvedValue([{ id: "s1", firstName: "Asha", lastName: "Rao", section: { classTeacherId: "staff-1" } }]);
  });

  it("lets the class teacher write a remark", async () => {
    actionEnv.session = sessionFor("TEACHER");
    expect(await saveExamRemarks("exam-1", { entries: [{ studentId: "s1", remark: "Great term." }] })).toEqual({ success: "Saved 1 remark." });
    expect(prisma().examStudentRemark.upsert).toHaveBeenCalled();
  });

  it("stops other teachers", async () => {
    actionEnv.session = sessionFor("TEACHER", { staffId: "staff-9" });
    expect((await saveExamRemarks("exam-1", { entries: [{ studentId: "s1", remark: "Hi" }] })).error).toMatch(/class teacher/);
  });

  it("clears a remark when emptied", async () => {
    prisma().examStudentRemark.findMany.mockResolvedValue([{ studentId: "s1", remark: "Old" }]);
    await saveExamRemarks("exam-1", { entries: [{ studentId: "s1", remark: "" }] });
    expect(prisma().examStudentRemark.deleteMany).toHaveBeenCalledWith({ where: { examId: "exam-1", studentId: "s1" } });
  });
});

describe("duplicateExam", () => {
  it("copies papers into a draft, shifting dates by the new start", async () => {
    prisma().exam.findFirst.mockResolvedValue({
      id: "exam-1",
      name: "Half Yearly",
      startDate: new Date("2025-11-03T00:00:00Z"),
      subjects: [
        { classId: "c1", subjectId: "maths", maxMarks: 80, passingMarks: 27, practicalMaxMarks: null, examDate: new Date("2025-11-05T00:00:00Z"), startTime: "09:00", endTime: "12:00", roomId: "r1" },
      ],
    });
    prisma().academicYear.findFirst.mockResolvedValue({ id: "ay-2", name: "2026-27" });
    prisma().exam.create.mockResolvedValue({ id: "exam-2", name: "Half Yearly 2026" });

    const result = await duplicateExam("exam-1", { name: "Half Yearly 2026", academicYearId: "ay-2", startDate: new Date("2026-11-02T00:00:00Z"), endDate: new Date("2026-11-10T00:00:00Z") });
    expect(result).toMatchObject({ examId: "exam-2" });
    const data = prisma().examSubject.createMany.mock.calls[0][0].data;
    expect(data[0]).toMatchObject({ examId: "exam-2", subjectId: "maths", roomId: "r1" });
    expect(data[0].examDate.toISOString().slice(0, 10)).toBe("2026-11-04");
    expect(prisma().examMark.createMany).not.toHaveBeenCalled();
  });
});

describe("saveGradingPolicy", () => {
  it("saves bands highest first", async () => {
    prisma().school.update.mockResolvedValue({});
    const result = await saveGradingPolicy({
      bands: [
        { min: 0, grade: "F", fail: true },
        { min: 50, grade: "P" },
        { min: 80, grade: "D" },
      ],
      passRule: "AGGREGATE",
      passPercent: 40,
    });
    expect(result.error).toBeUndefined();
    expect(prisma().school.update.mock.calls[0][0].data).toEqual({
      gradeBands: [{ min: 80, grade: "D" }, { min: 50, grade: "P" }, { min: 0, grade: "F", fail: true }],
      examPassRule: "AGGREGATE",
      examPassPercent: 40,
    });
  });

  it("needs a band starting at 0", async () => {
    const result = await saveGradingPolicy({ bands: [{ min: 50, grade: "P" }, { min: 80, grade: "D" }], passRule: "EACH_SUBJECT", passPercent: 33 });
    expect(result.error).toMatch(/start at 0%/);
  });
});

describe("saveFinalResultScheme", () => {
  it("requires weights adding to 100", async () => {
    const result = await saveFinalResultScheme({ academicYearId: "ay-1", weights: [{ examId: "a", weight: 30 }, { examId: "b", weight: 50 }] });
    expect(result.error).toMatch(/add up to 100/);
  });

  it("refuses exams from another year", async () => {
    prisma().academicYear.findFirst.mockResolvedValue({ id: "ay-1", name: "2026-27" });
    prisma().exam.findMany.mockResolvedValue([{ id: "a" }]);
    const result = await saveFinalResultScheme({ academicYearId: "ay-1", weights: [{ examId: "a", weight: 40 }, { examId: "b", weight: 60 }] });
    expect(result.error).toMatch(/belong to this academic year/);
  });
});
