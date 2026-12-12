import type { Prisma, PrismaClient, SalaryStructure } from "@prisma/client";
import { listWorkingDates } from "@/lib/working-days";
import { computePay, lossOfPayDays, monthBounds, type SalaryFigures } from "@/lib/payroll";

type Db = Prisma.TransactionClient | PrismaClient;

export function salaryFigures(s: Pick<SalaryStructure, keyof SalaryFigures>): SalaryFigures {
  return {
    basic: Number(s.basic),
    da: Number(s.da),
    hra: Number(s.hra),
    conveyance: Number(s.conveyance),
    otherAllowance: Number(s.otherAllowance),
    pf: Number(s.pf),
    esi: Number(s.esi),
    professionalTax: Number(s.professionalTax),
    tds: Number(s.tds),
    otherDeduction: Number(s.otherDeduction),
  };
}

/**
 * Pay slip rows for every active staff member with a salary, for one month.
 * Loss of pay comes from days before joining, approved unpaid leave and
 * unexcused absences; see `lossOfPayDays`. A handful of set-based queries —
 * never one per person. Shared by the payroll actions and the demo seed.
 */
export async function buildPayslips(db: Db, schoolId: string, year: number, month: number) {
  const { start, end } = monthBounds(year, month);
  const [school, holidays, staff] = await Promise.all([
    db.school.findUnique({ where: { id: schoolId }, select: { workingDays: true } }),
    db.holiday.findMany({ where: { schoolId, date: { gte: start, lte: end } }, select: { date: true } }),
    db.staff.findMany({
      where: { schoolId, employmentStatus: "ACTIVE", joiningDate: { lte: end }, salaryStructure: { isNot: null } },
      include: { salaryStructure: true },
    }),
  ]);
  const workingDates = listWorkingDates(start, end, school?.workingDays ?? [1, 2, 3, 4, 5, 6], holidays.map((h) => h.date));
  const staffIds = staff.map((s) => s.id);

  const [leaves, attendance] = await Promise.all([
    db.leaveRequest.findMany({
      where: { schoolId, staffId: { in: staffIds }, status: "APPROVED", startDate: { lte: end }, endDate: { gte: start } },
      select: { staffId: true, startDate: true, endDate: true, leaveType: { select: { isPaid: true } } },
    }),
    db.staffAttendance.findMany({
      where: { schoolId, staffId: { in: staffIds }, date: { gte: start, lte: end }, status: { in: ["ABSENT", "HALF_DAY"] } },
      select: { staffId: true, date: true, status: true },
    }),
  ]);

  const rows: Omit<Prisma.PayslipCreateManyInput, "runId">[] = staff.map((member) => {
    const mine = leaves.filter((l) => l.staffId === member.id);
    const lop = lossOfPayDays({
      workingDates,
      unpaidLeaves: mine.filter((l) => !l.leaveType.isPaid),
      approvedLeaves: mine,
      attendance: attendance.filter((a) => a.staffId === member.id),
      joiningDate: member.joiningDate,
    });
    const f = salaryFigures(member.salaryStructure!);
    const pay = computePay(f, { workingDays: workingDates.length, lopDays: lop.preJoiningDays + lop.unpaidLeaveDays + lop.absentDays });
    return {
      schoolId,
      staffId: member.id,
      workingDays: workingDates.length,
      preJoiningDays: lop.preJoiningDays,
      unpaidLeaveDays: lop.unpaidLeaveDays,
      absentDays: lop.absentDays,
      lopDays: pay.lopDays,
      ...f,
      otherDeduction: pay.otherDeduction,
      bonus: 0,
      lopDeduction: pay.lopDeduction,
      grossEarnings: pay.grossEarnings,
      totalDeductions: pay.totalDeductions,
      netPay: pay.netPay,
    };
  });
  return { rows, workingDays: workingDates.length };
}
