import "server-only";

import { prisma } from "@/lib/db";
import { roleCan, type Access } from "@/lib/rbac";

const LOW_ATTENDANCE_PCT = 75;
const LOW_ATTENDANCE_MIN_DAYS = 5;

function startOfToday() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}
function daysAgo(from: Date, days: number) {
  const d = new Date(from);
  d.setUTCDate(d.getUTCDate() - days);
  return d;
}
function isoDate(d: Date) {
  return d.toISOString().slice(0, 10);
}
function monthStart(from: Date, offset: number) {
  return new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + offset, 1));
}
function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return ((current - previous) / previous) * 100;
}

export type DailyAttendance = {
  date: string; // yyyy-mm-dd
  present: number;
  absent: number;
  late: number;
  other: number; // half-day + leave
  marked: number;
};

export type ClassAnalyticsRow = {
  id: string;
  name: string;
  students: number;
  sections: number;
  attendancePct: number | null; // last 30 days
};

export type ExamItem = { id: string; subject: string; className: string; examName: string; date: string; time: string | null; href: string };
export type TaskItem = { id: string; title: string; priority: string; status: string; dueDate: string | null; assignee: string | null; overdue: boolean };
export type AlertItem = { id: string; title: string; severity: string; href: string | null };
export type Insight = { id: string; tone: "emerald" | "amber" | "rose" | "blue" | "violet"; icon: "trend-up" | "trend-down" | "alert" | "wallet" | "users" | "calendar"; text: string; href?: string };

export type AdminDashboardData = {
  kpis: {
    activeStudents: number;
    studentsChangePct: number | null;
    studentsSpark: number[];
    todayAttendancePct: number | null;
    yesterdayAttendancePct: number | null;
    attendanceSpark: (number | null)[];
    todayMarked: number;
    activeStudentsForAttendance: number;
    staff: number;
    staffPresentToday: number;
    staffMarkedToday: number;
    staffSpark: number[];
    admissionsThisMonth: number;
    admissionsLastMonth: number;
    admissionsSpark: number[];
  };
  attendanceDaily: DailyAttendance[]; // last 90 days, oldest first
  classes: ClassAnalyticsRow[];
  exams: ExamItem[] | null; // null = no permission
  tasks: { items: TaskItem[]; pendingTotal: number; overdueTotal: number };
  attentionAlerts: { lowAttendanceCount: number; openAlerts: AlertItem[]; openAlertCount: number } | null;
  fees: { collectedThisMonth: number; collectedLastMonth: number; pending: number; overdue: number; overdueCount: number; collectionSpark: number[] } | null;
  pendingLeave: number;
  insights: Insight[];
  canUseAi: boolean;
};

export async function getAdminDashboardData(schoolId: string, role: Access, userId: string): Promise<AdminDashboardData> {
  const today = startOfToday();
  const ninetyDaysAgo = daysAgo(today, 89);
  const thirtyDaysAgo = daysAgo(today, 29);
  const sixMonthsAgo = monthStart(today, -5);
  const thisMonth = monthStart(today, 0);
  const lastMonth = monthStart(today, -1);

  const can = {
    fees: roleCan(role, "fees.view"),
    exams: roleCan(role, "exams.view"),
    tasks: roleCan(role, "tasks.view"),
    alerts: roleCan(role, "alerts.view"),
    attendance: roleCan(role, "attendance.student.view"),
    leave: roleCan(role, "leave.approve"),
    ai: roleCan(role, "ai.use"),
  };

  const [
    activeStudents,
    studentAdmissionDates,
    staffRows,
    attendanceGroups,
    staffToday,
    classes,
    sectionAttendance,
    studentAttendance30,
    examSubjects,
    tasks,
    pendingTaskCount,
    overdueTaskCount,
    openAlerts,
    openAlertCount,
    payments,
    unpaidItems,
    pendingLeave,
  ] = await Promise.all([
    prisma.student.count({ where: { schoolId, status: "ACTIVE" } }),
    prisma.student.findMany({ where: { schoolId, status: "ACTIVE" }, select: { admissionDate: true } }),
    prisma.staff.findMany({ where: { schoolId, employmentStatus: "ACTIVE" }, select: { joiningDate: true } }),
    prisma.studentAttendance.groupBy({
      by: ["date", "status"],
      where: { schoolId, date: { gte: ninetyDaysAgo, lte: today } },
      _count: true,
    }),
    prisma.staffAttendance.groupBy({ by: ["status"], where: { schoolId, date: today }, _count: true }),
    prisma.schoolClass.findMany({
      where: { schoolId },
      orderBy: { order: "asc" },
      select: {
        id: true,
        name: true,
        _count: { select: { students: { where: { status: "ACTIVE" } }, sections: true } },
        sections: { select: { id: true } },
      },
    }),
    prisma.studentAttendance.groupBy({
      by: ["sectionId", "status"],
      where: { schoolId, date: { gte: thirtyDaysAgo, lte: today } },
      _count: true,
    }),
    prisma.studentAttendance.groupBy({
      by: ["studentId", "status"],
      where: { schoolId, date: { gte: thirtyDaysAgo, lte: today } },
      _count: true,
    }),
    can.exams
      ? prisma.examSubject.findMany({
          where: { schoolId, examDate: { gte: today }, exam: { status: { not: "DRAFT" } } },
          include: { subject: { select: { name: true } }, class: { select: { name: true } }, exam: { select: { id: true, name: true } } },
          orderBy: [{ examDate: "asc" }, { startTime: "asc" }],
          take: 6,
        })
      : Promise.resolve([]),
    prisma.task.findMany({
      where: {
        schoolId,
        status: { in: ["PENDING", "IN_PROGRESS", "SUBMITTED"] },
        ...(can.tasks ? {} : { assignedToId: userId }),
      },
      include: { assignedTo: { select: { email: true, staff: { select: { firstName: true, lastName: true } } } } },
      orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
      take: 5,
    }),
    prisma.task.count({
      where: { schoolId, status: { in: ["PENDING", "IN_PROGRESS", "SUBMITTED"] }, ...(can.tasks ? {} : { assignedToId: userId }) },
    }),
    prisma.task.count({
      where: {
        schoolId,
        status: { in: ["PENDING", "IN_PROGRESS", "SUBMITTED"] },
        dueDate: { lt: today },
        ...(can.tasks ? {} : { assignedToId: userId }),
      },
    }),
    can.alerts
      ? prisma.alert.findMany({
          where: { schoolId, status: "OPEN" },
          orderBy: [{ severity: "desc" }, { updatedAt: "desc" }],
          take: 3,
          select: { id: true, title: true, severity: true, href: true },
        })
      : Promise.resolve([]),
    can.alerts ? prisma.alert.count({ where: { schoolId, status: "OPEN" } }) : Promise.resolve(0),
    can.fees
      ? prisma.feePayment.findMany({
          where: { schoolId, status: "SUCCESS", paymentDate: { gte: sixMonthsAgo } },
          select: { amount: true, paymentDate: true },
        })
      : Promise.resolve([]),
    can.fees
      ? prisma.studentFeeItem.findMany({
          where: { schoolId, status: { in: ["PENDING", "PARTIAL", "OVERDUE"] } },
          select: { amount: true, concessionAmount: true, lateFeeAmount: true, paidAmount: true, dueDate: true, status: true },
        })
      : Promise.resolve([]),
    can.leave ? prisma.leaveRequest.count({ where: { schoolId, status: "PENDING" } }) : Promise.resolve(0),
  ]);

  // ---- Daily attendance (90 days) --------------------------------------
  const byDay = new Map<string, DailyAttendance>();
  for (const g of attendanceGroups) {
    const key = isoDate(g.date);
    const e = byDay.get(key) ?? { date: key, present: 0, absent: 0, late: 0, other: 0, marked: 0 };
    e.marked += g._count;
    if (g.status === "PRESENT") e.present += g._count;
    else if (g.status === "ABSENT") e.absent += g._count;
    else if (g.status === "LATE") e.late += g._count;
    else e.other += g._count;
    byDay.set(key, e);
  }
  const attendanceDaily: DailyAttendance[] = Array.from({ length: 90 }).map((_, i) => {
    const key = isoDate(daysAgo(today, 89 - i));
    return byDay.get(key) ?? { date: key, present: 0, absent: 0, late: 0, other: 0, marked: 0 };
  });
  const dayPct = (d: DailyAttendance | undefined) => (d && d.marked > 0 ? ((d.present + d.late) / d.marked) * 100 : null);
  const todayRow = attendanceDaily[89];
  const yesterdayRow = [...attendanceDaily.slice(0, 89)].reverse().find((d) => d.marked > 0);
  const attendanceSpark = attendanceDaily.slice(-14).map((d) => (d.marked > 0 ? Math.round(dayPct(d)!) : null));

  // ---- Monthly series (last 6 months) ----------------------------------
  const monthEnds = Array.from({ length: 6 }).map((_, i) => monthStart(today, -4 + i)); // start of next month
  const cumulative = (dates: Date[]) => monthEnds.map((end, i) => (i === 5 ? dates.length : dates.filter((d) => d < end).length));
  const studentsSpark = cumulative(studentAdmissionDates.map((s) => s.admissionDate));
  const staffSpark = cumulative(staffRows.map((s) => s.joiningDate));
  const admissionsSpark = Array.from({ length: 6 }).map((_, i) => {
    const start = monthStart(today, -5 + i);
    const end = monthStart(today, -4 + i);
    return studentAdmissionDates.filter((s) => s.admissionDate >= start && s.admissionDate < end).length;
  });
  const admissionsThisMonth = studentAdmissionDates.filter((s) => s.admissionDate >= thisMonth).length;
  const admissionsLastMonth = studentAdmissionDates.filter((s) => s.admissionDate >= lastMonth && s.admissionDate < thisMonth).length;
  const studentsAtLastMonthEnd = studentAdmissionDates.filter((s) => s.admissionDate < thisMonth).length;

  // ---- Classes: strength + 30-day attendance ---------------------------
  const sectionToClass = new Map<string, string>();
  for (const c of classes) for (const s of c.sections) sectionToClass.set(s.id, c.id);
  const classAtt = new Map<string, { ok: number; marked: number }>();
  for (const g of sectionAttendance) {
    const classId = sectionToClass.get(g.sectionId);
    if (!classId) continue;
    const e = classAtt.get(classId) ?? { ok: 0, marked: 0 };
    e.marked += g._count;
    if (g.status === "PRESENT" || g.status === "LATE") e.ok += g._count;
    classAtt.set(classId, e);
  }
  const classRows: ClassAnalyticsRow[] = classes.map((c) => {
    const a = classAtt.get(c.id);
    return {
      id: c.id,
      name: c.name,
      students: c._count.students,
      sections: c._count.sections,
      attendancePct: a && a.marked > 0 ? Math.round((a.ok / a.marked) * 100) : null,
    };
  });

  // ---- Low attendance students (30 days) --------------------------------
  const perStudent = new Map<string, { ok: number; marked: number }>();
  for (const g of studentAttendance30) {
    const e = perStudent.get(g.studentId) ?? { ok: 0, marked: 0 };
    e.marked += g._count;
    if (g.status === "PRESENT" || g.status === "LATE") e.ok += g._count;
    perStudent.set(g.studentId, e);
  }
  let lowAttendanceCount = 0;
  for (const e of perStudent.values()) {
    if (e.marked >= LOW_ATTENDANCE_MIN_DAYS && (e.ok / e.marked) * 100 < LOW_ATTENDANCE_PCT) lowAttendanceCount++;
  }

  // ---- Fees ---------------------------------------------------------------
  let fees: AdminDashboardData["fees"] = null;
  if (can.fees) {
    const collectionSpark = Array.from({ length: 6 }).map((_, i) => {
      const start = monthStart(today, -5 + i);
      const end = monthStart(today, -4 + i);
      return Math.round(payments.filter((p) => p.paymentDate >= start && p.paymentDate < end).reduce((s, p) => s + Number(p.amount), 0));
    });
    let pending = 0;
    let overdue = 0;
    let overdueCount = 0;
    for (const item of unpaidItems) {
      const balance = Math.max(0, Number(item.amount) + Number(item.lateFeeAmount) - Number(item.concessionAmount) - Number(item.paidAmount));
      if (balance <= 0) continue;
      if (item.status === "OVERDUE" || item.dueDate < today) {
        overdue += balance;
        overdueCount++;
      } else pending += balance;
    }
    fees = {
      collectedThisMonth: collectionSpark[5],
      collectedLastMonth: collectionSpark[4],
      pending: Math.round(pending),
      overdue: Math.round(overdue),
      overdueCount,
      collectionSpark,
    };
  }

  // ---- Staff today ----------------------------------------------------------
  const staffMarkedToday = staffToday.reduce((s, g) => s + g._count, 0);
  const staffPresentToday = staffToday.filter((g) => g.status === "PRESENT" || g.status === "LATE").reduce((s, g) => s + g._count, 0);

  // ---- Insights (deterministic, from the data above) -----------------------
  const insights: Insight[] = [];
  const window = (from: number, to: number) => {
    const rows = attendanceDaily.slice(from, to).filter((d) => d.marked > 0);
    const marked = rows.reduce((s, d) => s + d.marked, 0);
    return marked > 0 ? (rows.reduce((s, d) => s + d.present + d.late, 0) / marked) * 100 : null;
  };
  const thisWeek = window(83, 90);
  const prevWeek = window(76, 83);
  if (thisWeek !== null && prevWeek !== null && Math.abs(thisWeek - prevWeek) >= 1) {
    const diff = thisWeek - prevWeek;
    insights.push({
      id: "att-week",
      tone: diff < 0 ? "rose" : "emerald",
      icon: diff < 0 ? "trend-down" : "trend-up",
      text: `Attendance ${diff < 0 ? "dropped" : "improved"} ${Math.abs(diff).toFixed(1)} pts this week (${thisWeek.toFixed(0)}% vs ${prevWeek.toFixed(0)}%).`,
      href: can.attendance ? "/attendance/students/report" : undefined,
    });
  }
  const measured = classRows.filter((c) => c.attendancePct !== null);
  if (measured.length >= 2) {
    const worst = measured.reduce((a, b) => (b.attendancePct! < a.attendancePct! ? b : a));
    insights.push({
      id: "att-class",
      tone: "amber",
      icon: "users",
      text: `${worst.name} has the highest absenteeism — ${100 - worst.attendancePct!}% of marked days missed in the last 30 days.`,
      href: can.attendance ? "/attendance/students/report" : undefined,
    });
  }
  if (fees && fees.overdue > 0) {
    insights.push({
      id: "fees-overdue",
      tone: "rose",
      icon: "wallet",
      text: `₹${fees.overdue.toLocaleString("en-IN")} in fees is overdue across ${fees.overdueCount} instalment${fees.overdueCount === 1 ? "" : "s"}.`,
      href: "/fees",
    });
  }
  if (lowAttendanceCount > 0) {
    insights.push({
      id: "low-att",
      tone: "amber",
      icon: "alert",
      text: `${lowAttendanceCount} student${lowAttendanceCount === 1 ? " is" : "s are"} below ${LOW_ATTENDANCE_PCT}% attendance this month.`,
      href: can.alerts ? "/alerts" : undefined,
    });
  }
  if (fees && fees.collectedLastMonth > 0) {
    const change = pctChange(fees.collectedThisMonth, fees.collectedLastMonth);
    if (change !== null && Math.abs(change) >= 5) {
      insights.push({
        id: "fees-trend",
        tone: change >= 0 ? "emerald" : "blue",
        icon: change >= 0 ? "trend-up" : "trend-down",
        text: `Fee collection is ${change >= 0 ? "up" : "down"} ${Math.abs(change).toFixed(0)}% on last month so far.`,
        href: "/fees",
      });
    }
  }
  if (admissionsThisMonth > 0 && admissionsThisMonth > admissionsLastMonth) {
    insights.push({
      id: "admissions",
      tone: "violet",
      icon: "users",
      text: `${admissionsThisMonth} new admission${admissionsThisMonth === 1 ? "" : "s"} this month — ahead of last month's ${admissionsLastMonth}.`,
      href: "/students",
    });
  }
  if (pendingLeave > 0) {
    insights.push({
      id: "leave",
      tone: "blue",
      icon: "calendar",
      text: `${pendingLeave} leave request${pendingLeave === 1 ? " is" : "s are"} waiting for approval.`,
      href: "/leave",
    });
  }

  return {
    kpis: {
      activeStudents,
      studentsChangePct: pctChange(activeStudents, studentsAtLastMonthEnd),
      studentsSpark,
      todayAttendancePct: dayPct(todayRow),
      yesterdayAttendancePct: dayPct(yesterdayRow),
      attendanceSpark,
      todayMarked: todayRow.marked,
      activeStudentsForAttendance: activeStudents,
      staff: staffRows.length,
      staffPresentToday,
      staffMarkedToday,
      staffSpark,
      admissionsThisMonth,
      admissionsLastMonth,
      admissionsSpark,
    },
    attendanceDaily,
    classes: classRows,
    exams: can.exams
      ? examSubjects.map((s) => ({
          id: s.id,
          subject: s.subject.name,
          className: s.class.name,
          examName: s.exam.name,
          date: isoDate(s.examDate!),
          time: s.startTime ? `${s.startTime}${s.endTime ? `–${s.endTime}` : ""}` : null,
          href: `/exams/${s.exam.id}`,
        }))
      : null,
    tasks: {
      items: tasks.map((t) => ({
        id: t.id,
        title: t.title,
        priority: t.priority,
        status: t.status,
        dueDate: t.dueDate ? isoDate(t.dueDate) : null,
        assignee: t.assignedTo ? (t.assignedTo.staff ? `${t.assignedTo.staff.firstName} ${t.assignedTo.staff.lastName}` : t.assignedTo.email) : null,
        overdue: !!t.dueDate && t.dueDate < today,
      })),
      pendingTotal: pendingTaskCount,
      overdueTotal: overdueTaskCount,
    },
    attentionAlerts: can.alerts || can.attendance
      ? {
          lowAttendanceCount,
          openAlerts: openAlerts.map((a) => ({ id: a.id, title: a.title, severity: a.severity, href: a.href })),
          openAlertCount,
        }
      : null,
    fees,
    pendingLeave,
    insights: insights.slice(0, 4),
    canUseAi: can.ai,
  };
}
