import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/guard", async () => (await import("../../test/action-mocks")).mockGuard());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/email", async (importOriginal) => ({ ...(await importOriginal<object>()), sendEmail: vi.fn().mockResolvedValue(undefined) }));

import { importStudents, updateStudent, type BulkImportRow } from "./students";

const prisma = () => actionEnv.db.prisma;

const existing = {
  id: "stu-1",
  schoolId: "school-1",
  admissionNumber: "2025001",
  firstName: "Nikhil",
  lastName: "Singh",
  dob: new Date("2015-06-12T00:00:00Z"),
  gender: "MALE",
  classId: "class-1",
  sectionId: "sec-1a",
  rollNumber: null,
  admissionDate: new Date("2025-04-01T00:00:00Z"),
  phone: null,
  email: null,
  guardians: [{ guardian: { id: "g-1", firstName: "Rohan", lastName: "Singh", relation: "Father", phone: "+919876543210" } }],
};

const fullRow: BulkImportRow = {
  admissionNumber: "2025001",
  firstName: "Nikhil",
  lastName: "Singh",
  dob: "2015-06-12",
  gender: "MALE",
  className: "Class 1",
  sectionName: "A",
  admissionDate: "2025-04-01",
  guardianName: "Rohan Singh",
  guardianPhone: "9876543210",
  guardianRelation: "Father",
};

beforeEach(() => {
  actionEnv.db.reset();
  actionEnv.session = sessionFor("SCHOOL_ADMIN");
  prisma().schoolClass.findMany.mockResolvedValue([
    { id: "class-1", name: "Class 1" },
    { id: "class-2", name: "Class 2" },
  ]);
  prisma().section.findMany.mockResolvedValue([
    { id: "sec-1a", classId: "class-1", name: "A" },
    { id: "sec-1b", classId: "class-1", name: "B" },
    { id: "sec-2a", classId: "class-2", name: "A" },
  ]);
  prisma().section.findFirst.mockResolvedValue({ id: "sec-1a" });
  prisma().student.update.mockImplementation(async ({ data }: { data: object }) => ({ ...existing, ...data }));
  prisma().student.create.mockImplementation(async ({ data }: { data: object }) => ({ id: "stu-new", ...data }));
});

describe("importStudents", () => {
  it("fills in roll number, phone and email on an existing student", async () => {
    prisma().student.findUnique.mockResolvedValue(existing);
    const res = await importStudents([{ ...fullRow, rollNumber: "7", phone: "9123456789", email: "Nikhil@Example.com" }]);

    expect(res).toEqual({ imported: 0, updated: 1, unchanged: 0, skipped: [], parentLoginEmails: [], movedLogins: [] });
    expect(prisma().student.update).toHaveBeenCalledWith({
      where: { id: "stu-1" },
      data: { rollNumber: "7", phone: "+919123456789", email: "nikhil@example.com" },
    });
    expect(prisma().student.create).not.toHaveBeenCalled();
    expect(prisma().auditLog.createMany).toHaveBeenCalledTimes(1);
  });

  it("accepts a file with just admission number and roll number", async () => {
    prisma().student.findUnique.mockResolvedValue(existing);
    const res = await importStudents([{ admissionNumber: "2025001", rollNumber: "12" }]);

    expect(res.updated).toBe(1);
    expect(prisma().student.update).toHaveBeenCalledWith({ where: { id: "stu-1" }, data: { rollNumber: "12" } });
  });

  it("leaves a student alone when the row matches what's saved (re-importing an export)", async () => {
    prisma().student.findUnique.mockResolvedValue(existing);
    const res = await importStudents([fullRow]);

    expect(res).toEqual({ imported: 0, updated: 0, unchanged: 1, skipped: [], parentLoginEmails: [], movedLogins: [] });
    expect(prisma().student.update).not.toHaveBeenCalled();
    expect(prisma().auditLog.createMany).not.toHaveBeenCalled();
  });

  it("moves a student to another section of the same class with only the section given", async () => {
    prisma().student.findUnique.mockResolvedValue(existing);
    await importStudents([{ admissionNumber: "2025001", sectionName: "B" }]);
    expect(prisma().student.update).toHaveBeenCalledWith({ where: { id: "stu-1" }, data: { sectionId: "sec-1b" } });
  });

  it("updates the primary guardian's phone", async () => {
    prisma().student.findUnique.mockResolvedValue(existing);
    prisma().guardian.update.mockImplementation(async ({ data }: { data: object }) => ({ ...existing.guardians[0].guardian, ...data }));
    const res = await importStudents([{ ...fullRow, guardianPhone: "9000000001" }]);

    expect(res.updated).toBe(1);
    expect(prisma().guardian.update).toHaveBeenCalledWith({ where: { id: "g-1" }, data: { phone: "+919000000001" } });
    expect(prisma().student.update).not.toHaveBeenCalled();
  });

  it("creates a new student with roll number, phone and email", async () => {
    prisma().student.findUnique.mockResolvedValue(null);
    prisma().guardian.create.mockResolvedValue({ id: "g-new" });
    const res = await importStudents([{ ...fullRow, admissionNumber: "2025099", rollNumber: "3", phone: "9123456789", email: "a@b.in" }]);

    expect(res).toEqual({ imported: 1, updated: 0, unchanged: 0, skipped: [], parentLoginEmails: [], movedLogins: [] });
    expect(prisma().student.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ admissionNumber: "2025099", rollNumber: "3", phone: "+919123456789", email: "a@b.in", classId: "class-1", sectionId: "sec-1a" }),
    });
  });

  it("says what a new student is missing", async () => {
    prisma().student.findUnique.mockResolvedValue(null);
    const res = await importStudents([{ admissionNumber: "2025099", rollNumber: "3" }]);
    expect(res.skipped).toEqual([{ row: 2, reason: "New student needs: First Name, Last Name, Date of Birth, Gender, Class, Section, Admission Date" }]);
  });

  it("skips bad phone numbers and duplicate admission numbers in the file", async () => {
    prisma().student.findUnique.mockResolvedValue(existing);
    const res = await importStudents([
      { admissionNumber: "2025001", phone: "12345" },
      { admissionNumber: "2025001", rollNumber: "4" },
    ]);
    expect(res.skipped).toEqual([
      { row: 2, reason: 'Invalid phone "12345"' },
      { row: 3, reason: 'Admission number "2025001" appears more than once in the file' },
    ]);
    expect(prisma().student.update).not.toHaveBeenCalled();
  });
});

describe("updateStudent", () => {
  const input = {
    admissionNumber: "2025001",
    firstName: "Nikhil",
    lastName: "Singh",
    dob: "2015-06-12",
    gender: "MALE" as const,
    classId: "class-1",
    sectionId: "sec-1a",
    admissionDate: "2025-04-01",
    guardians: [
      { guardianId: "g-1", firstName: "Rohan", lastName: "Singh", relation: "Father", phone: "9876543210", isPrimary: true },
      { firstName: "Meera", lastName: "Singh", relation: "Mother", phone: "9876543211", isPrimary: false },
    ],
  };

  it("updates kept guardians in place so their login and siblings stay linked", async () => {
    prisma().student.findFirst.mockResolvedValueOnce({
      ...existing,
      guardians: [
        { id: "link-1", guardianId: "g-1", isPrimary: true, guardian: { id: "g-1", userId: "parent-user", firstName: "Rohan", lastName: "Singh", relation: "Father", phone: "+919876543210" } },
        { id: "link-2", guardianId: "g-2", isPrimary: false, guardian: { id: "g-2", userId: null, firstName: "Old", lastName: "Contact", relation: "Uncle", phone: "+919876543212" } },
      ],
    });
    prisma().student.findFirst.mockResolvedValueOnce(null);
    prisma().guardian.create.mockResolvedValue({ id: "g-new" });
    prisma().studentGuardian.count.mockResolvedValue(0);

    expect(await updateStudent("stu-1", input as never)).toEqual({ success: "Student details updated." });
    expect(prisma().guardian.update.mock.calls[0][0]).toMatchObject({ where: { id: "g-1" } });
    expect(prisma().guardian.delete).toHaveBeenCalledTimes(1);
    expect(prisma().guardian.delete).toHaveBeenCalledWith({ where: { id: "g-2" } });
    expect(prisma().guardian.create).toHaveBeenCalledTimes(1);
  });

  const withLoggedInFather = () => {
    prisma().student.findFirst.mockResolvedValueOnce({
      ...existing,
      userId: null,
      guardians: [
        { id: "link-1", guardianId: "g-1", isPrimary: true, guardian: { id: "g-1", userId: "parent-user", firstName: "Rohan", lastName: "Singh", relation: "Father", phone: "+919876543210", email: "old@example.com" } },
      ],
    });
    prisma().student.findFirst.mockResolvedValueOnce(null);
    prisma().user.findMany.mockResolvedValue([{ id: "parent-user", email: "old@example.com" }]);
  };

  it("moves a guardian's login to their new email with a fresh password", async () => {
    withLoggedInFather();
    prisma().user.findUnique.mockResolvedValue(null);
    const result = await updateStudent("stu-1", { ...input, guardians: [{ ...input.guardians[0], email: "New@Example.com" }] } as never);

    expect(result.success).toContain("now signs in with new@example.com");
    expect(prisma().user.update.mock.calls[0][0]).toMatchObject({ where: { id: "parent-user" }, data: { email: "new@example.com", mustChangePassword: true } });
  });

  it("refuses a new email that another login already uses", async () => {
    withLoggedInFather();
    prisma().user.findUnique.mockResolvedValue({ id: "someone-else" });
    const result = await updateStudent("stu-1", { ...input, guardians: [{ ...input.guardians[0], email: "taken@example.com" }] } as never);

    expect(result).toEqual({ error: "taken@example.com is already used by another login." });
    expect(prisma().user.update).not.toHaveBeenCalled();
  });

  it("refuses a section from another school", async () => {
    prisma().student.findFirst.mockResolvedValueOnce({ ...existing, guardians: [] });
    prisma().section.findFirst.mockResolvedValue(null);
    const result = await updateStudent("stu-1", { ...input, sectionId: "other-school-sec" } as never);

    expect(result).toEqual({ error: "Selected section does not belong to the selected class." });
    expect(prisma().section.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "other-school-sec", schoolId: "school-1", classId: "class-1" } }));
    expect(prisma().student.update).not.toHaveBeenCalled();
  });

  it("refuses a house from another school", async () => {
    prisma().student.findFirst.mockResolvedValueOnce({ ...existing, guardians: [] });
    prisma().house.findFirst.mockResolvedValue(null);
    const result = await updateStudent("stu-1", { ...input, houseId: "other-school-house" } as never);

    expect(result).toEqual({ error: "House not found." });
    expect(prisma().house.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "other-school-house", schoolId: "school-1" } }));
    expect(prisma().student.update).not.toHaveBeenCalled();
  });
});
