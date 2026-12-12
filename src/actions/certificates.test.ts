import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/guard", async () => (await import("../../test/action-mocks")).mockGuard());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { cancelCertificate, issueCertificate } from "./certificates";

const prisma = () => actionEnv.db.prisma;

const student = {
  id: "stu-1",
  firstName: "Riya",
  lastName: "Sharma",
  admissionNumber: "ADM-1001",
  status: "ACTIVE",
  gender: "FEMALE",
  dob: new Date("2013-04-12T00:00:00Z"),
  admissionDate: new Date("2019-06-03T00:00:00Z"),
  class: { name: "Class 8" },
  section: { name: "A" },
  guardians: [{ guardian: { relation: "Father", firstName: "Rakesh", lastName: "Sharma" } }],
};

const tc = { admissionNumber: "adm-1001", issuedOn: "2026-10-13", leavingDate: "2026-10-10", reason: "Relocating", conduct: "Good", promotion: "PROMOTED", markTransferred: "true" };

beforeEach(() => {
  actionEnv.db.reset();
  actionEnv.session = sessionFor("PRINCIPAL");
  prisma().student.findFirst.mockResolvedValue({ ...student });
  prisma().school.findUnique.mockResolvedValue({ currentAcademicYear: { name: "2026-27" } });
  prisma().certificate.count.mockResolvedValue(11);
  prisma().certificate.create.mockImplementation(async ({ data }: { data: object }) => ({ id: "cert-1", ...data }));
  prisma().student.update.mockResolvedValue({ ...student, status: "TRANSFERRED" });
});

describe("issueCertificate", () => {
  it("issues a numbered TC with a frozen copy of the student's details, and marks them transferred", async () => {
    const result = await issueCertificate("TRANSFER", tc);
    expect(result).toEqual({ success: "Transfer Certificate TC/2026/0012 issued to Riya Sharma.", certificateId: "cert-1" });
    const data = prisma().certificate.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ type: "TRANSFER", serialNumber: "TC/2026/0012", studentId: "stu-1", issuedOn: new Date("2026-10-13T00:00:00Z") });
    expect(data.snapshot).toMatchObject({ name: "Riya Sharma", classLabel: "Class 8-A", dob: "2013-04-12", father: "Rakesh Sharma", mother: null, academicYear: "2026-27" });
    expect(data.details).toMatchObject({ leavingDate: "2026-10-10", reason: "Relocating", promotion: "PROMOTED" });
    expect(prisma().student.update.mock.calls[0][0].data).toEqual({ status: "TRANSFERRED" });
  });

  it("can leave the student's status alone", async () => {
    await issueCertificate("TRANSFER", { ...tc, markTransferred: "false" });
    expect(prisma().student.update).not.toHaveBeenCalled();
  });

  it("refuses a second transfer certificate while one is valid", async () => {
    prisma().certificate.findFirst.mockResolvedValue({ serialNumber: "TC/2026/0003" });
    expect(await issueCertificate("TRANSFER", tc)).toEqual({ error: "Riya Sharma already has transfer certificate TC/2026/0003. Cancel it first to issue a new one." });
  });

  it("needs a purpose on a bonafide certificate", async () => {
    expect((await issueCertificate("BONAFIDE", { admissionNumber: "ADM-1001", issuedOn: "2026-10-13" })).error).toMatch(/what the certificate is for/);
  });

  it("explains an unknown admission number", async () => {
    prisma().student.findFirst.mockResolvedValue(null);
    expect(await issueCertificate("CHARACTER", { admissionNumber: "ADM-9", issuedOn: "2026-10-13", conduct: "Good" })).toEqual({ error: "No student with admission number ADM-9." });
  });

  it.each(["TEACHER", "ACCOUNTANT", "HR_ADMIN", "PARENT"] as const)("is closed to %s", async (role) => {
    actionEnv.session = sessionFor(role);
    await expect(issueCertificate("BONAFIDE", { admissionNumber: "ADM-1001", issuedOn: "2026-10-13", purpose: "Bank" })).rejects.toThrow("permission");
  });
});

describe("cancelCertificate", () => {
  it("marks it cancelled with the reason", async () => {
    prisma().certificate.findFirst.mockResolvedValue({ id: "cert-1", type: "BONAFIDE", serialNumber: "BC/2026/0001", studentId: "stu-1", cancelledAt: null });
    expect(await cancelCertificate("cert-1", { reason: "Wrong date" })).toEqual({ success: "BC/2026/0001 cancelled." });
    expect(prisma().certificate.update.mock.calls[0][0].data).toMatchObject({ cancelReason: "Wrong date" });
  });

  it("won't cancel twice", async () => {
    prisma().certificate.findFirst.mockResolvedValue({ id: "cert-1", cancelledAt: new Date() });
    expect(await cancelCertificate("cert-1", { reason: "Again" })).toEqual({ error: "This certificate is already cancelled." });
  });
});
