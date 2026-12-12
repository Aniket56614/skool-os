import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/guard", async () => (await import("../../test/action-mocks")).mockGuard());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { adjustPayslip, finalizePayroll, generatePayroll, markPayrollPaid, reopenPayroll, saveSalaryStructure } from "./payroll";

const prisma = () => actionEnv.db.prisma;
const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

const structure = { basic: 20000, da: 4000, hra: 5000, conveyance: 1000, otherAllowance: 0, pf: 1800, esi: 0, professionalTax: 200, tds: 0, otherDeduction: 0 };
const run = { id: "run-1", schoolId: "school-1", year: 2026, month: 10, status: "DRAFT", workingDays: 26 };

beforeEach(() => {
  actionEnv.db.reset();
  actionEnv.session = sessionFor("HR_ADMIN");
  prisma().payrollRun.findFirst.mockResolvedValue({ ...run });
  prisma().payrollRun.update.mockImplementation(async ({ data }: { data: object }) => ({ ...run, ...data }));
});

describe("generatePayroll", () => {
  beforeEach(() => {
    prisma().payrollRun.findUnique.mockResolvedValue(null);
    prisma().payrollRun.create.mockResolvedValue({ ...run });
    prisma().school.findUnique.mockResolvedValue({ workingDays: [1, 2, 3, 4, 5, 6] });
    prisma().holiday.findMany.mockResolvedValue([{ date: d("2026-10-02") }]);
    prisma().staff.findMany.mockResolvedValue([
      { id: "s-1", salaryStructure: structure },
      { id: "s-2", salaryStructure: { ...structure, basic: 30000 } },
    ]);
  });

  it("drafts a slip per salaried staff member, docking unpaid leave and unexcused absences", async () => {
    prisma().leaveRequest.findMany.mockResolvedValue([
      // s-1: two working days (Mon 5, Tue 6) of Leave Without Pay
      { staffId: "s-1", startDate: d("2026-10-05"), endDate: d("2026-10-06"), leaveType: { isPaid: false } },
      // s-2: paid casual leave, and marked absent on one of those days — not charged
      { staffId: "s-2", startDate: d("2026-10-12"), endDate: d("2026-10-12"), leaveType: { isPaid: true } },
    ]);
    prisma().staffAttendance.findMany.mockResolvedValue([
      { staffId: "s-1", date: d("2026-10-20"), status: "HALF_DAY" },
      { staffId: "s-2", date: d("2026-10-12"), status: "ABSENT" },
    ]);

    expect(await generatePayroll({ month: "2026-10" })).toEqual({ success: "October 2026 payroll drafted for 2 staff." });
    expect(prisma().payrollRun.create.mock.calls[0][0].data).toEqual({ schoolId: "school-1", year: 2026, month: 10, workingDays: 26 });
    const [a, b] = prisma().payslip.createMany.mock.calls[0][0].data;
    // 30000 gross; 2.5 LOP days of 26 → 2885 (rounded); deductions 2000 + 2885
    expect(a).toMatchObject({ runId: "run-1", staffId: "s-1", workingDays: 26, preJoiningDays: 0, unpaidLeaveDays: 2, absentDays: 0.5, lopDays: 2.5, lopDeduction: 2885, grossEarnings: 30000, totalDeductions: 4885, netPay: 25115 });
    expect(b).toMatchObject({ staffId: "s-2", lopDays: 0, lopDeduction: 0, grossEarnings: 40000, netPay: 38000 });
  });

  it("pays a mid-month joiner only from their joining date", async () => {
    prisma().staff.findMany.mockResolvedValue([{ id: "s-3", joiningDate: d("2026-10-15"), salaryStructure: structure }]);
    await generatePayroll({ month: "2026-10" });
    const [slip] = prisma().payslip.createMany.mock.calls[0][0].data;
    // 11 of 26 working days fall before 15 Oct: 30000 × 11 / 26 = 12692.31 → 12692
    expect(slip).toMatchObject({ preJoiningDays: 11, unpaidLeaveDays: 0, absentDays: 0, lopDays: 11, lopDeduction: 12692, netPay: 15308 });
  });

  it("only asks the database for staff who are active, joined by month end and have a salary", async () => {
    await generatePayroll({ month: "2026-10" });
    expect(prisma().staff.findMany.mock.calls[0][0].where).toEqual({ schoolId: "school-1", employmentStatus: "ACTIVE", joiningDate: { lte: d("2026-10-31") }, salaryStructure: { isNot: null } });
  });

  it("won't run the same month twice", async () => {
    prisma().payrollRun.findUnique.mockResolvedValue({ id: "run-0" });
    expect(await generatePayroll({ month: "2026-10" })).toEqual({ error: "Payroll for October 2026 already exists. Open it to recalculate or edit." });
  });

  it("explains when nobody has a salary yet", async () => {
    prisma().staff.findMany.mockResolvedValue([]);
    expect((await generatePayroll({ month: "2026-10" })).error).toMatch(/No active staff have a salary/);
    expect(prisma().payrollRun.create).not.toHaveBeenCalled();
  });

  it.each(["TEACHER", "ACADEMIC_COORDINATOR", "LIBRARIAN", "PARENT"] as const)("is closed to %s", async (role) => {
    actionEnv.session = sessionFor(role);
    await expect(generatePayroll({ month: "2026-10" })).rejects.toThrow("permission");
  });
});

describe("adjustPayslip", () => {
  const slip = { id: "slip-1", runId: "run-1", workingDays: 26, ...structure, run: { status: "DRAFT" }, staff: { firstName: "Asha", lastName: "Rao" } };

  it("recomputes net pay from the slip's own figures", async () => {
    prisma().payslip.findFirst.mockResolvedValue({ ...slip });
    prisma().payslip.update.mockResolvedValue({});
    expect(await adjustPayslip("slip-1", { lopDays: "1", bonus: "1000", otherDeduction: "", note: "Diwali bonus" })).toEqual({ success: "Pay slip updated. Net pay ₹27,846." });
    expect(prisma().payslip.update.mock.calls[0][0].data).toMatchObject({ lopDays: 1, lopDeduction: 1154, bonus: 1000, otherDeduction: 0, grossEarnings: 31000, netPay: 27846, note: "Diwali bonus" });
  });

  it("is locked once the payroll is finalized", async () => {
    prisma().payslip.findFirst.mockResolvedValue({ ...slip, run: { status: "FINALIZED" } });
    expect(await adjustPayslip("slip-1", { lopDays: "0" })).toEqual({ error: "This payroll is finalized. Reopen it to make changes." });
  });

  it("rejects more loss-of-pay days than working days, and odd fractions", async () => {
    prisma().payslip.findFirst.mockResolvedValue({ ...slip });
    expect(await adjustPayslip("slip-1", { lopDays: "30" })).toEqual({ error: "Loss-of-pay days can't be more than the 26 working days." });
    expect(await adjustPayslip("slip-1", { lopDays: "1.3" })).toEqual({ error: "Use whole or half days" });
  });
});

describe("run lifecycle", () => {
  it("finalizes a draft that has slips", async () => {
    prisma().payslip.count.mockResolvedValue(3);
    expect((await finalizePayroll("run-1")).success).toMatch(/finalized/);
    expect(prisma().payrollRun.update.mock.calls[0][0].data).toMatchObject({ status: "FINALIZED" });
  });

  it("marks only a finalized run as paid", async () => {
    expect(await markPayrollPaid("run-1", { paidOn: "2026-11-01" })).toEqual({ error: "Finalize the payroll before marking it paid." });
    prisma().payrollRun.findFirst.mockResolvedValue({ ...run, status: "FINALIZED" });
    expect((await markPayrollPaid("run-1", { paidOn: "2026-11-01" })).success).toBeDefined();
    expect(prisma().payrollRun.update.mock.calls[0][0].data).toEqual({ status: "PAID", paidOn: d("2026-11-01") });
  });

  it("won't reopen a paid month", async () => {
    prisma().payrollRun.findFirst.mockResolvedValue({ ...run, status: "PAID" });
    expect(await reopenPayroll("run-1")).toEqual({ error: "Salaries for this month are marked as paid, so it can't be reopened." });
  });
});

describe("saveSalaryStructure", () => {
  it("validates PAN and IFSC and saves the structure", async () => {
    prisma().staff.findFirst.mockResolvedValue({ id: "s-1", firstName: "Asha", lastName: "Rao", employeeId: "EMP-1", salaryStructure: null });
    prisma().salaryStructure.upsert.mockResolvedValue({ id: "ss-1" });
    expect(await saveSalaryStructure("s-1", { basic: "20000", pan: "abcde1234" })).toEqual({ error: "Enter a valid PAN, e.g. ABCDE1234F" });
    expect(await saveSalaryStructure("s-1", { basic: "20000", hra: "5000", pan: "abcde1234f", ifsc: "sbin0001234" })).toEqual({ success: "Salary saved for Asha Rao." });
    expect(prisma().salaryStructure.upsert.mock.calls[0][0].create).toMatchObject({ basic: 20000, hra: 5000, da: 0, pan: "ABCDE1234F", ifsc: "SBIN0001234" });
  });
});
