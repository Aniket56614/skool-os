import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/guard", async () => (await import("../../test/action-mocks")).mockGuard());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/notifications", () => ({
  notifyGuardiansOfStudents: vi.fn(),
  notifyUsers: vi.fn(),
  guardianUserIdsForStudents: vi.fn().mockResolvedValue(["guardian-user-1"]),
}));

import { notifyUsers } from "@/lib/notifications";
import { createHomework, deleteHomework, markAllSubmitted, reviewSubmission, setStudentSubmission, updateHomework } from "./homework";

const prisma = () => actionEnv.db.prisma;

const homework = { id: "hw-1", schoolId: "school-1", sectionId: "sec-1", title: "Fractions", createdById: "user-1" };
const student = { id: "stu-1", schoolId: "school-1", sectionId: "sec-1", firstName: "Asha", lastName: "Rao" };
const input = { homeworkId: "hw-1", studentId: "stu-1", submitted: true };

beforeEach(() => {
  vi.mocked(notifyUsers).mockClear();
  actionEnv.db.reset();
  actionEnv.session = sessionFor("TEACHER");
  prisma().homework.findFirst.mockResolvedValue(homework);
  prisma().student.findFirst.mockResolvedValue(student);
  prisma().homeworkSubmission.upsert.mockResolvedValue({ id: "sub-1" });
});

describe("setStudentSubmission", () => {
  it("lets the teacher who assigned the homework mark a student as handed in", async () => {
    const result = await setStudentSubmission(input);
    expect(result.error).toBeUndefined();
    expect(prisma().homeworkSubmission.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { homeworkId_studentId: { homeworkId: "hw-1", studentId: "stu-1" } } })
    );
  });

  it("blocks a teacher from marking homework someone else assigned", async () => {
    actionEnv.session = sessionFor("TEACHER", { userId: "user-2" });
    const result = await setStudentSubmission(input);
    expect(result.error).toMatch(/homework you assigned/);
    expect(prisma().homeworkSubmission.upsert).not.toHaveBeenCalled();
  });

  it("lets a school admin mark any homework", async () => {
    actionEnv.session = sessionFor("SCHOOL_ADMIN", { userId: "admin-1" });
    const result = await setStudentSubmission(input);
    expect(result.error).toBeUndefined();
    expect(prisma().homeworkSubmission.upsert).toHaveBeenCalled();
  });

  it("rejects a student outside the homework's section", async () => {
    prisma().student.findFirst.mockResolvedValue({ ...student, sectionId: "sec-2" });
    const result = await setStudentSubmission(input);
    expect(result.error).toMatch(/not assigned/);
  });

  it("undoes a hand-in by deleting the submission", async () => {
    prisma().homeworkSubmission.findUnique.mockResolvedValue({ id: "sub-1", submittedAt: new Date() });
    const result = await setStudentSubmission({ ...input, submitted: false });
    expect(result.error).toBeUndefined();
    expect(prisma().homeworkSubmission.delete).toHaveBeenCalled();
  });

  it("keeps the student's own note and files when undoing", async () => {
    prisma().homeworkSubmission.findUnique.mockResolvedValue({ id: "sub-1", submittedAt: new Date(), notes: "done", _count: { attachments: 1 } });
    const result = await setStudentSubmission({ ...input, submitted: false });
    expect(result.error).toBeUndefined();
    expect(prisma().homeworkSubmission.delete).not.toHaveBeenCalled();
    expect(prisma().homeworkSubmission.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ submittedAt: null }) }));
  });

  it("does not let students use it", async () => {
    actionEnv.session = sessionFor("STUDENT");
    await expect(setStudentSubmission(input)).rejects.toThrow(/permission/);
  });
});

describe("createHomework", () => {
  const base = { subjectId: "subj-1", title: "Fractions", dueDate: new Date("2026-10-20") };

  beforeEach(() => {
    actionEnv.session = sessionFor("SCHOOL_ADMIN");
    prisma().subject.findFirst.mockResolvedValue({ id: "subj-1", name: "Maths" });
    prisma().homework.create.mockImplementation(async ({ data }: { data: { sectionId: string } }) => ({ id: `hw-${data.sectionId}`, ...data }));
  });

  it("creates one homework per selected section", async () => {
    prisma().section.findMany.mockResolvedValue([
      { id: "sec-1", name: "A", class: { name: "8" } },
      { id: "sec-2", name: "B", class: { name: "8" } },
    ]);
    const result = await createHomework({ ...base, sectionIds: ["sec-1", "sec-2"] });
    expect(result.success).toMatch(/2 sections/);
    expect(prisma().homework.create).toHaveBeenCalledTimes(2);
  });

  it("rejects a section from another school", async () => {
    prisma().section.findMany.mockResolvedValue([{ id: "sec-1", name: "A", class: { name: "8" } }]);
    const result = await createHomework({ ...base, sectionIds: ["sec-1", "sec-x"] });
    expect(result.error).toMatch(/Section not found/);
    expect(prisma().homework.create).not.toHaveBeenCalled();
  });
});

describe("updateHomework", () => {
  it("won't move homework to another section once students have handed in", async () => {
    actionEnv.session = sessionFor("SCHOOL_ADMIN");
    prisma().homework.findFirst.mockResolvedValue({ ...homework, dueDate: new Date("2026-10-20") });
    prisma().section.findFirst.mockResolvedValue({ id: "sec-2" });
    prisma().homeworkSubmission.count.mockResolvedValue(3);
    const result = await updateHomework("hw-1", { sectionIds: ["sec-2"], subjectId: "subj-1", title: "Fractions", dueDate: new Date("2026-10-20") });
    expect(result.error).toMatch(/section can't change/);
    expect(prisma().homework.update).not.toHaveBeenCalled();
  });
});

describe("deleteHomework", () => {
  it("deletes the teacher's own homework", async () => {
    const result = await deleteHomework("hw-1");
    expect(result.error).toBeUndefined();
    expect(prisma().homework.delete).toHaveBeenCalledWith({ where: { id: "hw-1" } });
  });

  it("blocks deleting another teacher's homework", async () => {
    actionEnv.session = sessionFor("TEACHER", { userId: "user-2" });
    const result = await deleteHomework("hw-1");
    expect(result.error).toMatch(/homework you assigned/);
    expect(prisma().homework.delete).not.toHaveBeenCalled();
  });
});

describe("markAllSubmitted", () => {
  it("hands in every pending student in one go", async () => {
    prisma().student.findMany.mockResolvedValue([{ id: "stu-1" }, { id: "stu-2" }]);
    const result = await markAllSubmitted("hw-1");
    expect(result.success).toMatch(/2 students/);
    expect(prisma().homeworkSubmission.createMany).toHaveBeenCalledWith(expect.objectContaining({ skipDuplicates: true }));
  });

  it("does nothing when nobody is pending", async () => {
    const result = await markAllSubmitted("hw-1");
    expect(result.success).toMatch(/already/);
    expect(prisma().homeworkSubmission.createMany).not.toHaveBeenCalled();
  });
});

describe("reviewSubmission", () => {
  const review = { homeworkId: "hw-1", studentId: "stu-1", grade: "8/10", feedback: "Good work" };

  it("saves feedback and notifies the student and guardians on first review", async () => {
    prisma().homeworkSubmission.findUnique.mockResolvedValue({
      id: "sub-1",
      submittedAt: new Date(),
      reviewedAt: null,
      student: { ...student, userId: "student-user-1" },
    });
    const result = await reviewSubmission(review);
    expect(result.error).toBeUndefined();
    expect(prisma().homeworkSubmission.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ grade: "8/10", reviewedById: "user-1" }) })
    );
    expect(notifyUsers).toHaveBeenCalledWith(expect.objectContaining({ userIds: ["student-user-1", "guardian-user-1"] }));
  });

  it("refuses to review work that hasn't been handed in", async () => {
    prisma().homeworkSubmission.findUnique.mockResolvedValue(null);
    const result = await reviewSubmission(review);
    expect(result.error).toMatch(/hasn't handed in/);
  });

  it("needs a mark or a comment", async () => {
    const result = await reviewSubmission({ homeworkId: "hw-1", studentId: "stu-1" });
    expect(result.error).toMatch(/mark or a comment/);
  });
});

describe("createHomework for teachers", () => {
  const base = { subjectId: "subj-1", title: "Fractions", dueDate: new Date("2026-10-20") };

  beforeEach(() => {
    prisma().subject.findFirst.mockResolvedValue({ id: "subj-1", name: "Maths" });
    prisma().section.findMany.mockImplementation(async ({ where }: { where: { classTeacherId?: string } }) =>
      where.classTeacherId ? [] : [{ id: "sec-1", name: "A", class: { name: "8" } }]
    );
    prisma().homework.create.mockResolvedValue({ id: "hw-new" });
  });

  it("allows a section + subject on the teacher's timetable", async () => {
    prisma().timetableSlot.findMany.mockResolvedValue([{ sectionId: "sec-1", subjectId: "subj-1" }]);
    const result = await createHomework({ ...base, sectionIds: ["sec-1"] });
    expect(result.error).toBeUndefined();
  });

  it("rejects a section they only share a subject with, not teach", async () => {
    prisma().timetableSlot.findMany.mockResolvedValue([{ sectionId: "sec-2", subjectId: "subj-1" }]);
    const result = await createHomework({ ...base, sectionIds: ["sec-1"] });
    expect(result.error).toMatch(/don't teach Maths in 8-A/);
    expect(prisma().homework.create).not.toHaveBeenCalled();
  });
});
