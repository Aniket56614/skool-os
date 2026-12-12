import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/password", () => ({ generateTempPassword: () => "Temp-Pass-1", hashPassword: async () => "hash" }));
vi.mock("@/lib/email", async (importOriginal) => ({ ...(await importOriginal<object>()), sendEmail: vi.fn().mockResolvedValue(undefined) }));

import { sendEmail } from "@/lib/email";
import { grantParentLogin, grantStudentLogin } from "./portal-access";

const prisma = () => actionEnv.db.prisma;
const actor = () => sessionFor("SCHOOL_ADMIN");

const guardian = (id: string, studentIds: string[], extra: object = {}) => ({
  id,
  schoolId: "school-1",
  userId: null,
  firstName: "Rohan",
  lastName: "Singh",
  phone: "+919876543210",
  email: "rohan@example.com",
  students: studentIds.map((studentId) => ({ id: `link-${id}-${studentId}`, studentId, student: { firstName: "Kid", lastName: studentId } })),
  ...extra,
});

beforeEach(() => {
  actionEnv.db.reset();
  vi.mocked(sendEmail).mockClear();
  prisma().user.create.mockImplementation(async ({ data }: { data: object }) => ({ id: "parent-user", lastLoginAt: null, ...data }));
  prisma().school.findUnique.mockResolvedValue({ name: "Green Valley" });
  prisma().studentGuardian.findMany.mockResolvedValue([
    { student: { firstName: "Kid", lastName: "A" } },
    { student: { firstName: "Kid", lastName: "B" } },
  ]);
});

describe("grantParentLogin", () => {
  it("creates one login for siblings recorded separately, merging the duplicate guardian", async () => {
    prisma().guardian.findMany.mockResolvedValue([guardian("g-1", ["A"]), guardian("g-2", ["B"])]);
    prisma().user.findUnique.mockResolvedValue(null);

    const outcome = await grantParentLogin(actor(), "school-1", " Rohan@Example.com ");

    expect(outcome).toMatchObject({ kind: "created", login: { email: "rohan@example.com", tempPassword: "Temp-Pass-1", emailSent: true } });
    expect(prisma().user.create.mock.calls[0][0].data).toMatchObject({ email: "rohan@example.com", role: "PARENT", mustChangePassword: true });
    expect(prisma().guardian.update).toHaveBeenCalledWith({ where: { id: "g-1" }, data: { userId: "parent-user" } });
    expect(prisma().studentGuardian.update).toHaveBeenCalledWith({ where: { id: "link-g-2-B" }, data: { guardianId: "g-1" } });
    expect(prisma().guardian.delete).toHaveBeenCalledWith({ where: { id: "g-2" } });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("adds a new child's guardian record to an existing parent login without a new password", async () => {
    const existing = guardian("g-1", ["A"], { userId: "parent-user" });
    prisma().guardian.findMany.mockResolvedValue([existing, guardian("g-3", ["C"])]);
    prisma().user.findUnique.mockResolvedValue({ id: "parent-user", role: "PARENT", schoolId: "school-1", guardian: existing });

    const outcome = await grantParentLogin(actor(), "school-1", "rohan@example.com");

    expect(outcome.kind).toBe("linked");
    expect(prisma().user.create).not.toHaveBeenCalled();
    expect(prisma().studentGuardian.update).toHaveBeenCalledWith({ where: { id: "link-g-3-C" }, data: { guardianId: "g-1" } });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("keeps both parents of the same child as separate records when they share an email", async () => {
    const father = guardian("g-1", ["A"], { userId: "parent-user" });
    prisma().guardian.findMany.mockResolvedValue([father, guardian("g-2", ["A"], { firstName: "Meera" })]);
    prisma().user.findUnique.mockResolvedValue({ id: "parent-user", role: "PARENT", schoolId: "school-1", guardian: father });

    const outcome = await grantParentLogin(actor(), "school-1", "rohan@example.com");

    expect(outcome).toMatchObject({ kind: "error" });
    expect(prisma().guardian.delete).not.toHaveBeenCalled();
  });

  it("refuses an email that already belongs to a staff login", async () => {
    prisma().guardian.findMany.mockResolvedValue([guardian("g-1", ["A"])]);
    prisma().user.findUnique.mockResolvedValue({ id: "staff-user", role: "TEACHER", schoolId: "school-1", guardian: null });

    expect(await grantParentLogin(actor(), "school-1", "rohan@example.com")).toMatchObject({ kind: "error" });
    expect(prisma().user.create).not.toHaveBeenCalled();
  });

  it("still returns the password when the email can't be sent", async () => {
    prisma().guardian.findMany.mockResolvedValue([guardian("g-1", ["A"])]);
    prisma().user.findUnique.mockResolvedValue(null);
    vi.mocked(sendEmail).mockRejectedValueOnce(new Error("SMTP down"));

    expect(await grantParentLogin(actor(), "school-1", "rohan@example.com")).toMatchObject({
      kind: "created",
      login: { tempPassword: "Temp-Pass-1", emailSent: false },
    });
  });
});

describe("grantStudentLogin", () => {
  it("needs an email on the student record", async () => {
    prisma().student.findFirst.mockResolvedValue({ id: "stu-1", userId: null, email: null, firstName: "Kid", lastName: "A" });
    expect(await grantStudentLogin(actor(), "school-1", "stu-1")).toMatchObject({ kind: "error" });
  });

  it("creates and links a student login", async () => {
    prisma().student.findFirst.mockResolvedValue({ id: "stu-1", userId: null, email: "kid@example.com", firstName: "Kid", lastName: "A", admissionNumber: "1" });
    prisma().user.findUnique.mockResolvedValue(null);

    expect(await grantStudentLogin(actor(), "school-1", "stu-1")).toMatchObject({ kind: "created", login: { email: "kid@example.com" } });
    expect(prisma().user.create.mock.calls[0][0].data).toMatchObject({ role: "STUDENT", email: "kid@example.com" });
    expect(prisma().student.update).toHaveBeenCalledWith({ where: { id: "stu-1" }, data: { userId: "parent-user" } });
  });
});
