import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/guard", async () => (await import("../../test/action-mocks")).mockGuard());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ notifyGuardiansOfStudents: vi.fn() }));

import { notifyGuardiansOfStudents } from "@/lib/notifications";
import { addExamSubjects, createExam, deleteExam, enterExamMarks, updateExamStatus, upsertExamSubject } from "./exams";

const prisma = () => actionEnv.db.prisma;

beforeEach(() => {
  actionEnv.db.reset();
  vi.mocked(notifyGuardiansOfStudents).mockClear();
  actionEnv.session = sessionFor("TEACHER");
});

describe("enterExamMarks", () => {
  const examSubject = {
    id: "es-1",
    examId: "exam-1",
    classId: "class-1",
    subjectId: "maths",
    maxMarks: 80,
    exam: { name: "Mid-term" },
    subject: { name: "Mathematics" },
  };

  function teachesSubject(teaches = true, classTeacher = false) {
    prisma().examSubject.findFirst.mockResolvedValue(examSubject);
    prisma().timetableSlot.findFirst.mockResolvedValue(teaches ? { id: "slot-1" } : null);
    prisma().section.findFirst.mockResolvedValue(classTeacher ? { id: "sec-1" } : null);
    prisma().student.findMany.mockResolvedValue([
      { id: "s1", firstName: "Asha", lastName: "Rao" },
      { id: "s2", firstName: "Vikram", lastName: "Shah" },
    ]);
  }
  const upserts = () => prisma().examMark.upsert.mock.calls.map((c: [{ where: object; create: object; update: object }]) => c[0]);

  it("saves marks and absences for a teacher who teaches the subject", async () => {
    teachesSubject();

    const result = await enterExamMarks({
      examSubjectId: "es-1",
      entries: [
        { studentId: "s1", marksObtained: 72, isAbsent: false },
        { studentId: "s2", marksObtained: 50, isAbsent: true },
      ],
    });

    expect(result).toEqual({ success: "Marks saved." });
    expect(upserts()).toHaveLength(2);
    expect(upserts()[0]).toMatchObject({
      where: { examSubjectId_studentId: { examSubjectId: "es-1", studentId: "s1" } },
      update: { marksObtained: 72, isAbsent: false, enteredById: "user-1" },
    });
    // An absent student's stray number is discarded.
    expect(upserts()[1]).toMatchObject({ create: { marksObtained: null, isAbsent: true }, update: { marksObtained: null, isAbsent: true } });
  });

  it("lets a class teacher enter marks even without a timetable slot", async () => {
    teachesSubject(false, true);
    expect(await enterExamMarks({ examSubjectId: "es-1", entries: [{ studentId: "s1", marksObtained: 10, isAbsent: false }] })).toEqual({
      success: "Marks saved.",
    });
  });

  it("refuses a teacher who neither teaches the subject nor is class teacher", async () => {
    teachesSubject(false, false);

    const result = await enterExamMarks({ examSubjectId: "es-1", entries: [{ studentId: "s1", marksObtained: 10, isAbsent: false }] });

    expect(result.error).toMatch(/only enter marks for a subject you teach/);
    expect(prisma().examMark.upsert).not.toHaveBeenCalled();
  });

  it("checks teaching rights against this teacher, subject and class", async () => {
    teachesSubject();
    await enterExamMarks({ examSubjectId: "es-1", entries: [{ studentId: "s1", marksObtained: 10, isAbsent: false }] });
    expect(prisma().timetableSlot.findFirst).toHaveBeenCalledWith({
      where: { schoolId: "school-1", staffId: "staff-1", subjectId: "maths", section: { classId: "class-1" } },
    });
  });

  it("rejects the whole batch if any mark exceeds the maximum", async () => {
    teachesSubject();

    const result = await enterExamMarks({
      examSubjectId: "es-1",
      entries: [
        { studentId: "s1", marksObtained: 80, isAbsent: false },
        { studentId: "s2", marksObtained: 81, isAbsent: false },
      ],
    });

    expect(result).toEqual({ error: "Marks for Vikram Shah exceed the maximum of 80." });
    expect(prisma().$transaction).not.toHaveBeenCalled();
  });

  it("accepts a mark exactly at the maximum", async () => {
    teachesSubject();
    expect(await enterExamMarks({ examSubjectId: "es-1", entries: [{ studentId: "s1", marksObtained: 80, isAbsent: false }] })).toEqual({
      success: "Marks saved.",
    });
  });

  it("drops students who are not active in the exam's class", async () => {
    teachesSubject();

    await enterExamMarks({
      examSubjectId: "es-1",
      entries: [
        { studentId: "s1", marksObtained: 60, isAbsent: false },
        { studentId: "intruder", marksObtained: 80, isAbsent: false },
      ],
    });

    expect(prisma().student.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: ["s1", "intruder"] }, classId: "class-1", schoolId: "school-1", status: "ACTIVE" } })
    );
    expect(upserts().map((u: { where: { examSubjectId_studentId: { studentId: string } } }) => u.where.examSubjectId_studentId.studentId)).toEqual([
      "s1",
    ]);
  });

  it("errors when no submitted student belongs to the class", async () => {
    teachesSubject();
    prisma().student.findMany.mockResolvedValue([]);
    expect(await enterExamMarks({ examSubjectId: "es-1", entries: [{ studentId: "x", marksObtained: 1, isAbsent: false }] })).toEqual({
      error: "No valid students to save marks for.",
    });
  });

  it("requires a linked staff profile", async () => {
    actionEnv.session = sessionFor("TEACHER", { staffId: null });
    expect(await enterExamMarks({ examSubjectId: "es-1", entries: [{ studentId: "s1", marksObtained: 1, isAbsent: false }] })).toEqual({
      error: "No staff profile linked to your account.",
    });
  });

  it.each(["ACCOUNTANT", "PARENT", "STUDENT"] as const)("is forbidden for a %s", async (role) => {
    actionEnv.session = sessionFor(role);
    await expect(enterExamMarks({ examSubjectId: "es-1", entries: [{ studentId: "s1", marksObtained: 1, isAbsent: false }] })).rejects.toThrow(
      "permission"
    );
  });
});

describe("updateExamStatus", () => {
  beforeEach(() => {
    actionEnv.session = sessionFor("SCHOOL_ADMIN");
  });

  it.each([
    ["DRAFT", "ONGOING"],
    ["SCHEDULED", "DRAFT"],
    ["COMPLETED", "ONGOING"],
    ["ONGOING", "ONGOING"],
  ] as const)("refuses to move an exam from %s to %s", async (from, to) => {
    prisma().exam.findFirst.mockResolvedValue({ id: "exam-1", status: from, subjects: [] });

    expect((await updateExamStatus("exam-1", { status: to })).error).toMatch(/forward one stage/);
    expect(prisma().exam.update).not.toHaveBeenCalled();
  });

  it("moves forward one stage and notifies guardians when scheduled", async () => {
    prisma().exam.findFirst.mockResolvedValue({
      id: "exam-1",
      name: "Half Yearly",
      status: "DRAFT",
      subjects: [{ classId: "class-1", examDate: null, startTime: null, subject: { name: "Maths" } }],
    });
    prisma().student.findMany.mockResolvedValue([{ id: "s1" }, { id: "s2" }]);

    expect(await updateExamStatus("exam-1", { status: "SCHEDULED" })).toEqual({ success: "Exam marked as SCHEDULED." });
    expect(prisma().exam.update).toHaveBeenCalledWith({ where: { id: "exam-1" }, data: { status: "SCHEDULED" } });
    expect(notifyGuardiansOfStudents).toHaveBeenCalledWith(expect.objectContaining({ category: "EXAM", studentIds: ["s1", "s2"] }));
  });

  it("does not let a teacher change exam status", async () => {
    actionEnv.session = sessionFor("TEACHER");
    await expect(updateExamStatus("exam-1", { status: "SCHEDULED" })).rejects.toThrow("permission");
  });
});

describe("upsertExamSubject", () => {
  it("refuses to change the schedule of a completed exam", async () => {
    actionEnv.session = sessionFor("SCHOOL_ADMIN");
    prisma().exam.findFirst.mockResolvedValue({ id: "exam-1", status: "COMPLETED" });

    const result = await upsertExamSubject("exam-1", { classId: "c1", subjectId: "sub1", maxMarks: 100, passingMarks: 33 });

    expect(result).toEqual({ error: "Cannot modify the schedule of a completed exam." });
    expect(prisma().examSubject.update).not.toHaveBeenCalled();
    expect(prisma().examSubject.create).not.toHaveBeenCalled();
  });
});

describe("enterExamMarks — exam admins and published results", () => {
  const examSubject = {
    id: "es-1",
    examId: "exam-1",
    classId: "class-1",
    subjectId: "maths",
    maxMarks: 80,
    exam: { name: "Mid-term", status: "COMPLETED" },
    subject: { name: "Mathematics" },
  };
  const entries = [{ studentId: "s1", marksObtained: 70, isAbsent: false }];

  beforeEach(() => {
    prisma().examSubject.findFirst.mockResolvedValue(examSubject);
    prisma().student.findMany.mockResolvedValue([{ id: "s1", firstName: "Asha", lastName: "Rao" }]);
  });

  it("lets a school admin correct marks for any subject, even after results are out", async () => {
    actionEnv.session = sessionFor("SCHOOL_ADMIN");
    expect(await enterExamMarks({ examSubjectId: "es-1", entries })).toEqual({ success: "Marks saved." });
    expect(prisma().timetableSlot.findFirst).not.toHaveBeenCalled();
  });

  it("stops a teacher changing marks once results are published", async () => {
    prisma().timetableSlot.findFirst.mockResolvedValue({ id: "slot-1" });
    expect((await enterExamMarks({ examSubjectId: "es-1", entries })).error).toMatch(/published/);
    expect(prisma().examMark.upsert).not.toHaveBeenCalled();
  });
});

describe("addExamSubjects", () => {
  beforeEach(() => {
    actionEnv.session = sessionFor("SCHOOL_ADMIN");
    prisma().exam.findFirst.mockResolvedValue({ id: "exam-1", name: "Half Yearly", status: "DRAFT" });
    prisma().schoolClass.findMany.mockResolvedValue([
      { id: "c1", name: "Class 1" },
      { id: "c2", name: "Class 2" },
    ]);
    prisma().subject.findMany.mockResolvedValue([
      { id: "maths", name: "Maths" },
      { id: "eng", name: "English" },
    ]);
  });

  it("adds every subject to every class, skipping papers already scheduled", async () => {
    prisma().examSubject.findMany.mockResolvedValue([{ classId: "c1", subjectId: "maths" }]);
    const result = await addExamSubjects("exam-1", { classIds: ["c1", "c2"], subjectIds: ["maths", "eng"], maxMarks: 100, passingMarks: 33 });
    expect(result.added).toBe(3);
    expect(result.success).toMatch(/1 already scheduled/);
    const data = prisma().examSubject.createMany.mock.calls[0][0].data;
    expect(data.map((d: { classId: string; subjectId: string }) => `${d.classId}:${d.subjectId}`)).toEqual(["c1:eng", "c2:maths", "c2:eng"]);
  });

  it("rejects a class from another school", async () => {
    const result = await addExamSubjects("exam-1", { classIds: ["c1", "c2", "cx"], subjectIds: ["maths"], maxMarks: 100, passingMarks: 33 });
    expect(result.error).toBe("Class not found.");
    expect(prisma().examSubject.createMany).not.toHaveBeenCalled();
  });

  it("refuses a completed exam", async () => {
    prisma().exam.findFirst.mockResolvedValue({ id: "exam-1", name: "Half Yearly", status: "COMPLETED" });
    const result = await addExamSubjects("exam-1", { classIds: ["c1"], subjectIds: ["maths"], maxMarks: 100, passingMarks: 33 });
    expect(result.error).toMatch(/completed exam/);
  });

  it("is forbidden for a teacher", async () => {
    actionEnv.session = sessionFor("TEACHER");
    await expect(addExamSubjects("exam-1", { classIds: ["c1"], subjectIds: ["maths"], maxMarks: 100, passingMarks: 33 })).rejects.toThrow("permission");
  });
});

describe("deleteExam", () => {
  beforeEach(() => {
    actionEnv.session = sessionFor("SCHOOL_ADMIN");
    prisma().exam.findFirst.mockResolvedValue({ id: "exam-1", name: "Half Yearly" });
  });

  it("deletes an exam with no marks", async () => {
    prisma().examMark.count.mockResolvedValue(0);
    expect(await deleteExam("exam-1")).toEqual({ success: "Exam deleted." });
    expect(prisma().exam.delete).toHaveBeenCalledWith({ where: { id: "exam-1" } });
  });

  it("keeps an exam once marks are entered", async () => {
    prisma().examMark.count.mockResolvedValue(4);
    expect((await deleteExam("exam-1")).error).toMatch(/can't be deleted/);
    expect(prisma().exam.delete).not.toHaveBeenCalled();
  });
});

describe("createExam with papers", () => {
  const details = { name: "Half Yearly", academicYearId: "ay-1", startDate: new Date("2026-11-02"), endDate: new Date("2026-11-10") };

  beforeEach(() => {
    actionEnv.session = sessionFor("SCHOOL_ADMIN");
    prisma().academicYear.findFirst.mockResolvedValue({ id: "ay-1", name: "2026-27" });
    prisma().exam.create.mockResolvedValue({ id: "exam-1", name: "Half Yearly" });
    prisma().schoolClass.findMany.mockResolvedValue([{ id: "c1", name: "Class 1" }]);
    prisma().subject.findMany.mockResolvedValue([
      { id: "maths", name: "Maths" },
      { id: "eng", name: "English" },
    ]);
  });

  it("creates the exam and its papers together, dropping duplicate pairs", async () => {
    const result = await createExam(details, {
      pairs: [
        { classId: "c1", subjectId: "maths" },
        { classId: "c1", subjectId: "eng" },
        { classId: "c1", subjectId: "maths" },
      ],
      maxMarks: 80,
      passingMarks: 27,
    });
    expect(result).toEqual({ success: "Exam created with 2 papers.", examId: "exam-1" });
    expect(prisma().examSubject.createMany.mock.calls[0][0].data).toEqual([
      expect.objectContaining({ examId: "exam-1", classId: "c1", subjectId: "maths", maxMarks: 80, passingMarks: 27 }),
      expect.objectContaining({ classId: "c1", subjectId: "eng" }),
    ]);
  });

  it("refuses a class from another school before creating anything", async () => {
    prisma().schoolClass.findMany.mockResolvedValue([]);
    prisma().subject.findMany.mockResolvedValue([{ id: "maths", name: "Maths" }]);
    const result = await createExam(details, { pairs: [{ classId: "cx", subjectId: "maths" }], maxMarks: 100, passingMarks: 33 });
    expect(result.error).toBe("Class not found.");
    expect(prisma().exam.create).not.toHaveBeenCalled();
  });

  it("still creates a bare exam with no papers", async () => {
    expect(await createExam(details)).toEqual({ success: "Exam created.", examId: "exam-1" });
    expect(prisma().examSubject.createMany).not.toHaveBeenCalled();
  });
});
