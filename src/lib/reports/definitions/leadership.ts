import "server-only";

import { prisma } from "@/lib/db";
import { outstandingAmount } from "@/lib/fees";
import {
  ATTENDANCE_SCALE,
  addDaysUtc,
  deltaPts,
  deltaRel,
  fullName,
  isoDay,
  money,
  moneyCompact,
  parseMonth,
  pctText,
  percent,
  plural,
  round1,
  signalFor,
  todayUtc,
} from "../helpers";
import type { Cell, ReportInsight, ReportDefinition } from "../types";

const EVENT_TYPES = ["Admission", "Absence", "Fee payment", "Exam result"];

export const studentHistoryReport: ReportDefinition = {
  key: "student-history",
  title: "Student Profile Report",
  description: "One student's attendance, results and fees over time, compared with their section — ready for a parent meeting.",
  answers: ["How is this student doing against the class?", "What are their strong and weak subjects?", "Do they owe fees?"],
  category: "Students",
  permission: "attendance.student.view",
  filters: [
    { name: "admissionNumber", label: "Admission number", type: "text", placeholder: "e.g. ADM-1001" },
    { name: "event", label: "Show", type: "select", placeholder: "All events", options: EVENT_TYPES.map((e) => ({ value: e, label: e })) },
  ],
  async run({ schoolId, params }) {
    const admissionNumber = params.admissionNumber?.trim();
    if (!admissionNumber) return { columns: [], rows: [], note: "Enter an admission number to build the student's report." };

    const student = await prisma.student.findFirst({
      where: { schoolId, admissionNumber: { equals: admissionNumber, mode: "insensitive" } },
      include: {
        class: true,
        section: true,
        guardians: { where: { isPrimary: true }, take: 1, include: { guardian: true } },
      },
    });
    if (!student) return { columns: [], rows: [], note: `No student found with admission number "${admissionNumber}".` };

    const [attendance, sectionAttendance, payments, feeItems, marks] = await Promise.all([
      prisma.studentAttendance.findMany({
        where: { studentId: student.id },
        orderBy: { date: "desc" },
        take: 400,
        select: { date: true, status: true, remarks: true },
      }),
      prisma.studentAttendance.groupBy({ by: ["status"], where: { schoolId, sectionId: student.sectionId }, _count: true }),
      prisma.feePayment.findMany({
        where: { studentId: student.id, status: { in: ["SUCCESS", "PARTIALLY_REFUNDED"] } },
        include: { receipt: true },
      }),
      prisma.studentFeeItem.findMany({
        where: { studentId: student.id, status: { in: ["PENDING", "PARTIAL", "OVERDUE"] } },
        select: { amount: true, concessionAmount: true, lateFeeAmount: true, paidAmount: true, dueDate: true },
      }),
      prisma.examMark.findMany({
        where: { studentId: student.id },
        include: { examSubject: { include: { exam: true, subject: true } } },
      }),
    ]);

    const today = todayUtc();
    const present = attendance.filter((a) => a.status === "PRESENT").length;
    const attPct = percent(present, attendance.length);
    const sectionPct = percent(
      sectionAttendance.find((g) => g.status === "PRESENT")?._count ?? 0,
      sectionAttendance.reduce((s, g) => s + g._count, 0)
    );
    const outstanding = feeItems.reduce((s, i) => s + outstandingAmount(i), 0);
    const overdue = feeItems.filter((i) => i.dueDate < today).reduce((s, i) => s + outstandingAmount(i), 0);
    const recentAbsences = attendance.filter((a) => a.status === "ABSENT" && a.date >= addDaysUtc(today, -30)).length;
    const guardian = student.guardians[0]?.guardian;

    const scoredMarks = marks.filter((m) => !m.isAbsent && m.marksObtained !== null);
    const pctOf = (m: (typeof marks)[number]) => (Number(m.marksObtained) / Number(m.examSubject.maxMarks)) * 100;
    const avgScore = scoredMarks.length ? round1(scoredMarks.reduce((s, m) => s + pctOf(m), 0) / scoredMarks.length) : null;

    // Monthly attendance, oldest first.
    const months = new Map<string, { p: number; n: number }>();
    for (const a of [...attendance].reverse()) {
      const k = isoDay(a.date).slice(0, 7);
      const m = months.get(k) ?? { p: 0, n: 0 };
      m.n += 1;
      if (a.status === "PRESENT") m.p += 1;
      months.set(k, m);
    }
    const monthPoints = [...months.entries()].slice(-12).map(([k, m]) => ({
      label: new Date(`${k}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" }),
      value: percent(m.p, m.n),
      hint: `${m.p} of ${m.n} days present`,
    }));

    const exams = new Map<string, { name: string; start: Date; s: number; n: number }>();
    const subjects = new Map<string, { s: number; n: number }>();
    for (const m of scoredMarks) {
      const e = exams.get(m.examSubject.examId) ?? { name: m.examSubject.exam.name, start: m.examSubject.exam.startDate, s: 0, n: 0 };
      e.s += pctOf(m);
      e.n += 1;
      exams.set(m.examSubject.examId, e);
      const sub = subjects.get(m.examSubject.subject.name) ?? { s: 0, n: 0 };
      sub.s += pctOf(m);
      sub.n += 1;
      subjects.set(m.examSubject.subject.name, sub);
    }
    const subjectAvgs = [...subjects.entries()].map(([label, s]) => ({ label, value: round1(s.s / s.n) })).sort((a, b) => b.value - a.value);

    const insights: ReportInsight[] = [];
    if (attPct !== null && sectionPct !== null) {
      const diff = round1(attPct - sectionPct);
      insights.push({
        signal: signalFor(attPct, ATTENDANCE_SCALE),
        title: `Attendance ${attPct}% — ${Math.abs(diff)} points ${diff >= 0 ? "above" : "below"} the section`,
        detail: `${student.class.name} ${student.section.name} averages ${sectionPct}%.`,
      });
    }
    if (recentAbsences >= 3) {
      insights.push({ signal: "bad", title: `${recentAbsences} absences in the last 30 days`, detail: "A call to the family is recommended." });
    }
    if (subjectAvgs.length >= 2) {
      const best = subjectAvgs[0];
      const worst = subjectAvgs[subjectAvgs.length - 1];
      insights.push({ signal: "good", title: `Strongest in ${best.label}`, detail: `${best.value}% average across exams.` });
      insights.push({ signal: worst.value < 40 ? "bad" : "warn", title: `Needs support in ${worst.label}`, detail: `${worst.value}% average — the lowest of ${plural(subjectAvgs.length, "subject")}.` });
    }
    const examList = [...exams.values()].sort((a, b) => a.start.getTime() - b.start.getTime());
    if (examList.length >= 2) {
      const a = examList[examList.length - 2];
      const b = examList[examList.length - 1];
      const diff = round1(b.s / b.n - a.s / a.n);
      insights.push({ signal: diff >= 0 ? "good" : "warn", title: `${diff >= 0 ? "Improved" : "Dropped"} ${Math.abs(diff)} points since ${a.name}`, detail: `Latest exam: ${b.name}.` });
    }
    if (overdue > 0) {
      insights.push({ signal: "bad", title: `${money(overdue)} in overdue fees`, detail: "Raise at the meeting or share a payment reminder.", action: { label: "Open fee account", href: `/fees/students/${student.id}` } });
    }

    type Event = { date: string; type: string; detail: string; value: Cell };
    const events: Event[] = [
      { date: isoDay(student.admissionDate), type: "Admission", detail: `Admitted to ${student.class.name} ${student.section.name}`, value: null },
      ...attendance.filter((a) => a.status === "ABSENT").map((a) => ({ date: isoDay(a.date), type: "Absence", detail: a.remarks ?? "Marked absent", value: null })),
      ...payments.map((p) => ({
        date: isoDay(p.paymentDate),
        type: "Fee payment",
        detail: `${p.mode.replace(/_/g, " ").toLowerCase()}${p.receipt ? ` · Receipt ${p.receipt.receiptNumber}` : ""}`,
        value: money(Number(p.amount)),
      })),
      ...marks.map((m) => ({
        date: isoDay(m.examSubject.exam.startDate),
        type: "Exam result",
        detail: `${m.examSubject.exam.name} — ${m.examSubject.subject.name}`,
        value: m.isAbsent ? "Absent" : `${Number(m.marksObtained ?? 0)} / ${Number(m.examSubject.maxMarks)}`,
      })),
    ].sort((a, b) => (a.date < b.date ? 1 : -1));
    const rows = params.event ? events.filter((e) => e.type === params.event) : events;

    return {
      columns: [
        { key: "date", label: "Date", format: "date" },
        { key: "type", label: "Event" },
        { key: "detail", label: "Detail" },
        { key: "value", label: "Amount / marks", align: "right" },
      ],
      rows,
      kpis: [
        { label: "Attendance", value: pctText(attPct), signal: signalFor(attPct, ATTENDANCE_SCALE), hint: sectionPct !== null ? `Section average ${sectionPct}%` : undefined },
        { label: "Exam average", value: pctText(avgScore), hint: plural(scoredMarks.length, "paper") },
        { label: "Outstanding fees", value: moneyCompact(outstanding), signal: overdue > 0 ? "bad" : outstanding > 0 ? "warn" : "good", hint: overdue > 0 ? `${money(overdue)} overdue` : "Nothing overdue" },
        { label: "Absences (30 days)", value: recentAbsences.toLocaleString("en-IN"), signal: recentAbsences >= 3 ? "bad" : "neutral" },
      ],
      insights,
      charts: [
        { id: "attendance", kind: "trend", title: "Attendance by month", format: "percent", points: monthPoints, target: { value: 75, label: "75% minimum" } },
        {
          id: "subjects",
          kind: "ranked",
          title: "Average by subject",
          format: "percent",
          max: 100,
          scale: { good: 60, warn: 40 },
          items: subjectAvgs,
        },
        {
          id: "exams",
          kind: "columns",
          title: "Average by exam",
          format: "percent",
          wide: true,
          points: examList.map((e) => ({ label: e.name, value: round1(e.s / e.n) })),
        },
      ],
      scope: [
        `${fullName(student)} · ${student.admissionNumber}`,
        `${student.class.name} ${student.section.name}`,
        student.status.charAt(0) + student.status.slice(1).toLowerCase(),
        guardian ? `Guardian: ${fullName(guardian)} (${guardian.phone})` : "No primary guardian",
      ],
      note: "Attendance covers the most recent 400 marked days. Exam results are dated by the exam start date.",
    };
  },
};

type MonthMetrics = {
  admissions: number;
  studentAttendance: number | null;
  teacherAttendance: number | null;
  feesCollected: number;
  leaveDays: number;
  homeworkAssigned: number;
  examsHeld: number;
  tasksCompleted: number;
  alertsRaised: number;
};

async function metricsFor(schoolId: string, start: Date, end: Date): Promise<MonthMetrics> {
  const range = { gte: start, lt: end };
  const [admissions, stu, tea, fees, leave, homework, exams, tasks, alerts] = await Promise.all([
    prisma.student.count({ where: { schoolId, admissionDate: range } }),
    prisma.studentAttendance.groupBy({ by: ["status"], where: { schoolId, date: range }, _count: true }),
    prisma.staffAttendance.groupBy({
      by: ["status"],
      where: { schoolId, date: range, staff: { user: { role: "TEACHER" } } },
      _count: true,
    }),
    prisma.feePayment.aggregate({
      where: { schoolId, status: { in: ["SUCCESS", "PARTIALLY_REFUNDED"] }, paymentDate: range },
      _sum: { amount: true },
    }),
    prisma.leaveRequest.aggregate({ where: { schoolId, status: "APPROVED", startDate: range }, _sum: { days: true } }),
    prisma.homework.count({ where: { schoolId, createdAt: range } }),
    prisma.exam.count({ where: { schoolId, startDate: range } }),
    prisma.task.count({ where: { schoolId, resolvedAt: range } }),
    prisma.alert.count({ where: { schoolId, createdAt: range } }),
  ]);

  const attPct = (g: { status: string; _count: number }[]) =>
    percent(g.find((x) => x.status === "PRESENT")?._count ?? 0, g.reduce((s, x) => s + x._count, 0));

  return {
    admissions,
    studentAttendance: attPct(stu),
    teacherAttendance: attPct(tea),
    feesCollected: Number(fees._sum.amount ?? 0),
    leaveDays: leave._sum.days ?? 0,
    homeworkAssigned: homework,
    examsHeld: exams,
    tasksCompleted: tasks,
    alertsRaised: alerts,
  };
}

/** How each metric is read: rates compare in points; `good` says which way is better (null = neither). */
const METRICS: { key: keyof MonthMetrics; label: string; kind: "rate" | "money" | "count"; good: "up" | "down" | null }[] = [
  { key: "studentAttendance", label: "Student attendance", kind: "rate", good: "up" },
  { key: "teacherAttendance", label: "Teacher attendance", kind: "rate", good: "up" },
  { key: "feesCollected", label: "Fees collected", kind: "money", good: "up" },
  { key: "admissions", label: "New admissions", kind: "count", good: "up" },
  { key: "leaveDays", label: "Approved leave days", kind: "count", good: "down" },
  { key: "homeworkAssigned", label: "Homework assigned", kind: "count", good: null },
  { key: "examsHeld", label: "Exams held", kind: "count", good: null },
  { key: "tasksCompleted", label: "Tasks completed", kind: "count", good: "up" },
  { key: "alertsRaised", label: "Alerts raised", kind: "count", good: "down" },
];

function monthStart(d: Date, offset: number) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1));
}
const monthShort = (d: Date) => d.toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });

export const principalMonthlyReport: ReportDefinition = {
  key: "principal-monthly",
  title: "Principal Monthly Review",
  description: "The month in one page — every key metric against the previous month or the same month last year, with a 6-month trend.",
  answers: ["What improved and what slipped this month?", "How does this month compare to last year?", "Where should I focus next month?"],
  category: "Leadership",
  permission: "dashboard.principal",
  filters: [
    { name: "month", label: "Month", type: "month", default: "thisMonth" },
    { name: "compare", label: "Compare with", type: "select", placeholder: "Previous month", options: [{ value: "lastYear", label: "Same month last year" }] },
  ],
  async run({ schoolId, params, academicYearId }) {
    const month = parseMonth(params.month) ?? parseMonth(todayUtc().toISOString().slice(0, 7))!;
    const lastYear = params.compare === "lastYear";
    const cmpStart = lastYear ? monthStart(month.start, -12) : monthStart(month.start, -1);
    const cmpLabel = lastYear ? cmpStart.toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }) : "Previous month";
    const trendStarts = [-5, -4, -3, -2, -1, 0].map((o) => monthStart(month.start, o));

    // One month at a time: each month is already 9 parallel queries, and the
    // connection pool is small — running all months at once would exhaust it.
    const trend: MonthMetrics[] = [];
    for (const s of trendStarts) trend.push(await metricsFor(schoolId, s, monthStart(s, 1)));
    const cmpFromTrend = lastYear ? await metricsFor(schoolId, cmpStart, monthStart(cmpStart, 1)) : null;

    const [activeStudents, feeItems, topics] = await Promise.all([
      prisma.student.count({ where: { schoolId, status: "ACTIVE" } }),
      prisma.studentFeeItem.findMany({
        where: { schoolId, status: { in: ["PENDING", "PARTIAL", "OVERDUE"] } },
        select: { amount: true, concessionAmount: true, lateFeeAmount: true, paidAmount: true },
      }),
      academicYearId
        ? Promise.all([
            prisma.syllabusTopic.count({ where: { unit: { schoolId, academicYearId } } }),
            prisma.syllabusTopic.count({ where: { unit: { schoolId, academicYearId }, isCompleted: true } }),
          ])
        : Promise.resolve([0, 0]),
    ]);
    const cur = trend[5];
    const cmp = cmpFromTrend ?? trend[4];

    const comparison = lastYear ? `vs ${monthShort(cmpStart)}` : "vs previous month";
    const rows: Record<string, Cell>[] = [];
    const movers: { label: string; good: boolean; text: string; size: number }[] = [];
    for (const m of METRICS) {
      const c = cur[m.key];
      const p = cmp[m.key];
      const d =
        m.kind === "rate"
          ? deltaPts(c, p, comparison, m.good !== "down")
          : deltaRel(c ?? 0, p ?? 0, comparison, m.good === null ? null : m.good === "up");
      const fmt = (v: number | null) => (m.kind === "rate" ? pctText(v) : m.kind === "money" ? money(v ?? 0) : (v ?? 0).toLocaleString("en-IN"));
      const trendWord = !d || d.direction === "flat" || d.good === null ? "Steady" : d.good ? "Improved" : "Declined";
      rows.push({ metric: m.label, current: fmt(c), previous: fmt(p), change: d?.label ?? "—", trend: m.good === null ? "—" : trendWord });
      if (d && d.good !== null && d.direction !== "flat") {
        const size = m.kind === "rate" ? Math.abs((c ?? 0) - (p ?? 0)) * 3 : p ? Math.abs(((c ?? 0) - p) / p) * 100 : 0;
        movers.push({ label: m.label, good: d.good, text: `${fmt(p)} → ${fmt(c)} (${d.label})`, size });
      }
    }

    const outstanding = feeItems.reduce((s, i) => s + outstandingAmount(i), 0);
    const syllabus = percent(topics[1], topics[0]);
    const insights: ReportInsight[] = [
      ...movers
        .filter((m) => !m.good)
        .sort((a, b) => b.size - a.size)
        .slice(0, 3)
        .map((m) => ({ signal: "bad" as const, title: `${m.label} slipped`, detail: m.text })),
      ...movers
        .filter((m) => m.good)
        .sort((a, b) => b.size - a.size)
        .slice(0, 3)
        .map((m) => ({ signal: "good" as const, title: `${m.label} improved`, detail: m.text })),
    ];
    if (signalFor(cur.studentAttendance, ATTENDANCE_SCALE) !== "good" && cur.studentAttendance !== null) {
      insights.push({ signal: "warn", title: "Student attendance is under 90%", detail: "See the Student Attendance report for the students and classes pulling it down.", action: { label: "Open report", href: "/reports/student-attendance" } });
    }
    if (outstanding > 0) {
      insights.push({ signal: "info", title: `${moneyCompact(outstanding)} in fees still outstanding`, detail: "Across all classes, as of today.", action: { label: "See who owes", href: "/reports/outstanding-fees" } });
    }
    if (!insights.length) insights.push({ signal: "neutral", title: "A steady month", detail: "No metric moved meaningfully against the comparison month." });

    return {
      columns: [
        { key: "metric", label: "Metric" },
        { key: "current", label: month.label, align: "right" },
        { key: "previous", label: cmpLabel, align: "right" },
        { key: "change", label: "Change", align: "right" },
        { key: "trend", label: "Reading", format: "badge" },
      ],
      rows,
      kpis: [
        {
          label: "Student attendance",
          value: pctText(cur.studentAttendance),
          signal: signalFor(cur.studentAttendance, ATTENDANCE_SCALE),
          delta: deltaPts(cur.studentAttendance, cmp.studentAttendance, comparison),
        },
        { label: "Fees collected", value: moneyCompact(cur.feesCollected), hint: money(cur.feesCollected), delta: deltaRel(cur.feesCollected, cmp.feesCollected, comparison) },
        { label: "Active students", value: activeStudents.toLocaleString("en-IN"), hint: `${plural(cur.admissions, "new admission")} this month` },
        { label: "Syllabus covered", value: pctText(syllabus), hint: "Academic year to date" },
      ],
      insights,
      charts: [
        {
          id: "attendance",
          kind: "trend",
          title: "Student attendance, 6 months",
          format: "percent",
          target: { value: 90, label: "90% goal" },
          points: trend.map((t, i) => ({ label: monthShort(trendStarts[i]), value: t.studentAttendance })),
        },
        {
          id: "fees",
          kind: "columns",
          title: "Fees collected, 6 months",
          format: "money",
          points: trend.map((t, i) => ({ label: monthShort(trendStarts[i]), value: Math.round(t.feesCollected) })),
        },
        {
          id: "teachers",
          kind: "trend",
          title: "Teacher attendance, 6 months",
          format: "percent",
          points: trend.map((t, i) => ({ label: monthShort(trendStarts[i]), value: t.teacherAttendance })),
        },
        {
          id: "admissions",
          kind: "columns",
          title: "New admissions, 6 months",
          format: "number",
          points: trend.map((t, i) => ({ label: monthShort(trendStarts[i]), value: t.admissions })),
        },
      ],
      scope: [month.label, `Compared with ${lastYear ? cmpLabel : "the previous month"}`],
      note: "Active students, outstanding fees and syllabus coverage are as of today; everything else is for the selected month.",
    };
  },
};
