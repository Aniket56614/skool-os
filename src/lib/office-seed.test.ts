import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPrismaMock } from "../../test/prisma-mock";
import { seedOfficeData } from "../../prisma/office-seed";
import { salaryStructureSchema } from "@/lib/validations/payroll";

// The seed captures today's date at module load, before beforeEach runs.
vi.hoisted(() => { vi.useFakeTimers({ now: new Date("2026-10-13T06:00:00Z"), toFake: ["Date"] }); });

const db = createPrismaMock();
const p = db.prisma;
const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

const student = (n: number) => ({
  id: `stu-${n}`,
  firstName: `Kid${n}`,
  lastName: "Sharma",
  admissionNumber: `ADM-${String(n).padStart(3, "0")}`,
  dob: d("2014-01-01"),
  gender: n % 2 ? "MALE" : "FEMALE",
  admissionDate: d("2020-06-01"),
  classId: "class-1",
  class: { name: "Class 6" },
  section: { name: "A" },
  guardians: [{ isPrimary: true, guardian: { relation: "Father", firstName: "Raj", lastName: "Sharma", phone: "9876543210", email: null } }],
});

beforeEach(() => {
  db.reset();
  vi.useFakeTimers({ now: new Date("2026-10-13T06:00:00Z"), toFake: ["Date"] });
  p.user.findFirst.mockResolvedValue({ id: "admin-1", email: "admin@demo", staff: { firstName: "Asha", lastName: "Admin" } });
  p.schoolClass.findMany.mockResolvedValue([{ id: "class-1" }, { id: "class-2" }]);
  const students = Array.from({ length: 30 }, (_, i) => student(i + 1));
  p.student.findMany.mockImplementation(async ({ take }: { take?: number }) => students.slice(0, take));
  p.school.findUnique.mockResolvedValue({ workingDays: [1, 2, 3, 4, 5, 6], currentAcademicYear: { name: "2026-27" } });
  p.leaveType.findFirst.mockResolvedValue(null);
  p.leaveType.create.mockResolvedValue({ id: "lwp" });
  p.staff.findFirst.mockResolvedValue({ id: "t-1" });
  p.payrollRun.create.mockImplementation(async ({ data }: { data: object }) => ({ id: `run-${p.payrollRun.create.mock.calls.length}`, ...data }));
  // First call: staff missing a salary; later calls (inside buildPayslips): salaried staff.
  p.staff.findMany
    .mockResolvedValueOnce([
      { id: "s-1", designation: "Principal", lastName: "Kapoor" },
      { id: "s-2", designation: "Bus Driver", lastName: "Yadav" },
      { id: "s-3", designation: "PGT Physics", lastName: "Iyer" },
    ])
    .mockResolvedValue([
      { id: "s-1", joiningDate: d("2020-01-01"), salaryStructure: { basic: 65000, da: 6500, hra: 13000, conveyance: 1600, otherAllowance: 0, pf: 1800, esi: 0, professionalTax: 200, tds: 3700, otherDeduction: 0 } },
      { id: "lab", joiningDate: d("2026-09-12"), salaryStructure: { basic: 18000, da: 1800, hra: 3600, conveyance: 1600, otherAllowance: 0, pf: 1800, esi: 188, professionalTax: 200, tds: 0, otherDeduction: 0 } },
    ]);
});

describe("seedOfficeData", () => {
  it("fills admissions, certificates and payroll on a fresh Demo School", async () => {
    const result = await seedOfficeData(p, "school-1");
    expect(result).toEqual({ enquiries: 16, certificates: 5, salaries: 3, payrollRuns: 2, payslips: 4 });
  });

  it("numbers enquiries in the order they arrived and keeps each timeline in date order", async () => {
    await seedOfficeData(p, "school-1");
    const enquiries = p.admissionEnquiry.createMany.mock.calls[0][0].data;
    const times = enquiries.map((e: { createdAt: Date }) => e.createdAt.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(enquiries.map((e: { enquiryNumber: string }) => e.enquiryNumber).slice(0, 3)).toEqual(["ENQ-2026-0001", "ENQ-2026-0002", "ENQ-2026-0003"]);
    expect(enquiries.filter((e: { stage: string }) => e.stage === "ADMITTED")).toHaveLength(2);
    expect(enquiries.filter((e: { stage: string; lostReason: string | null }) => e.stage === "LOST" && e.lostReason)).toHaveLength(2);

    const activities = p.admissionActivity.createMany.mock.calls[0][0].data as { enquiryId: string; createdAt: Date; body: string }[];
    for (const e of enquiries) {
      const mine = activities.filter((a) => a.enquiryId === e.id).map((a) => a.createdAt.getTime());
      expect(mine.length).toBeGreaterThan(0);
      expect(mine).toEqual([...mine].sort((a, b) => a - b));
    }
    expect(activities.filter((a) => a.body.startsWith("Admitted as"))).toHaveLength(2);
    expect(activities.some((a) => a.body.includes("to Admitted"))).toBe(false);
    expect(activities[0]).toMatchObject({ authorName: "Asha Admin" });
  });

  it("issues serial-numbered certificates, one cancelled, and marks the TC student transferred", async () => {
    await seedOfficeData(p, "school-1");
    const certs = p.certificate.createMany.mock.calls[0][0].data;
    expect(certs.map((c: { serialNumber: string }) => c.serialNumber)).toEqual(["BC/2026/0001", "BC/2026/0002", "BC/2026/0003", "CC/2026/0001", "TC/2026/0001"]);
    expect(certs.filter((c: { cancelledAt: Date | null }) => c.cancelledAt)).toHaveLength(1);
    expect(certs[0].snapshot).toMatchObject({ classLabel: "Class 6-A", father: "Raj Sharma", academicYear: "2026-27" });
    expect(p.student.update.mock.calls[0][0]).toEqual({ where: { id: "stu-30" }, data: { status: "TRANSFERRED" } });
  });

  it("gives every salary valid PAN, IFSC and statutory deductions", async () => {
    await seedOfficeData(p, "school-1");
    const rows = p.salaryStructure.createMany.mock.calls[0][0].data;
    for (const r of rows) {
      const form = Object.fromEntries(Object.entries(r).filter(([k]) => !["schoolId", "staffId"].includes(k)).map(([k, v]) => [k, String(v)]));
      expect(salaryStructureSchema.safeParse(form).success).toBe(true);
      expect(r.pf).toBeLessThanOrEqual(1800);
      const gross = r.basic + r.da + r.hra + r.conveyance + r.otherAllowance;
      expect(r.esi > 0).toBe(gross <= 21000); // ESI only under the ₹21,000 wage ceiling
    }
    const [principal, driver] = rows;
    expect(principal.basic).toBe(65000);
    expect(principal.tds).toBeGreaterThan(0);
    expect(driver.basic).toBeLessThan(16000);
  });

  it("drafts last month's part-month slip for the mid-month joiner and records unpaid leave", async () => {
    await seedOfficeData(p, "school-1");
    expect(p.leaveType.create.mock.calls[0][0].data).toMatchObject({ name: "Leave Without Pay", isPaid: false });
    expect(p.staff.updateMany.mock.calls[0][0]).toEqual({ where: { schoolId: "school-1", employeeId: "DS-LAB01" }, data: { joiningDate: d("2026-09-12") } });
    expect(p.leaveRequest.create.mock.calls[0][0].data).toMatchObject({ staffId: "t-1", leaveTypeId: "lwp", status: "APPROVED", days: 2 });

    const [prior, last] = p.payrollRun.create.mock.calls.map((c: [{ data: object }]) => c[0].data);
    expect(prior).toMatchObject({ year: 2026, month: 8, status: "PAID", paidOn: d("2026-09-01") });
    expect(last).toMatchObject({ year: 2026, month: 9, status: "FINALIZED", paidOn: null });
    const septemberSlips = p.payslip.createMany.mock.calls[1][0].data;
    // September 2026, Mon–Sat: 1–11 Sep has 10 working days before the 12th.
    expect(septemberSlips.find((s: { staffId: string }) => s.staffId === "lab")).toMatchObject({ preJoiningDays: 10, lopDays: 10 });
  });

  it("leaves everything alone when re-run", async () => {
    for (const model of [p.admissionEnquiry, p.certificate, p.payrollRun]) model.count.mockResolvedValue(3);
    p.staff.findMany.mockReset().mockResolvedValue([]);
    p.leaveType.findFirst.mockResolvedValue({ id: "lwp" });
    expect(await seedOfficeData(p, "school-1")).toEqual({ enquiries: 0, certificates: 0, salaries: 0, payrollRuns: 0, payslips: 0 });
    expect(p.admissionEnquiry.createMany).not.toHaveBeenCalled();
    expect(p.leaveType.create).not.toHaveBeenCalled();
    expect(p.payrollRun.create).not.toHaveBeenCalled();
  });
});
