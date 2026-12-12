import "server-only";

import type { Gender, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  addCount,
  ATTENDANCE_SCALE,
  attendanceStanding,
  bump,
  dailyAttendance,
  dateRange,
  deltaPts,
  eachDay,
  emptyCounts,
  fullName,
  percent,
  plural,
  previousRange,
  rangeLabel,
  ranked,
  signalFor,
  type AttendanceCounts,
} from "../helpers";
import type { FilterDef, ReportChart, ReportInsight, ReportKpi, ReportDefinition } from "../types";

const GENDERS: Gender[] = ["MALE", "FEMALE", "OTHER"];

const BAND_FILTER: FilterDef = {
  name: "band",
  label: "Standing",
  type: "select",
  options: [
    { value: "risk", label: "At risk (below 75%)" },
    { value: "watch", label: "Watch (75–90%)" },
    { value: "regular", label: "Regular (90%+)" },
  ],
};

function inBand(pct: number | null, band: string | undefined): boolean {
  if (!band) return true;
  const s = signalFor(pct, ATTENDANCE_SCALE);
  return (band === "risk" && s === "bad") || (band === "watch" && s === "warn") || (band === "regular" && s === "good");
}

function overall(grouped: { status: string; _count: number }[]): number | null {
  const marked = grouped.reduce((s, g) => s + g._count, 0);
  return percent(grouped.filter((g) => g.status === "PRESENT").reduce((s, g) => s + g._count, 0), marked);
}

/** The pieces both attendance reports share: distribution, weekday pattern, trend. */
function sharedAnalysis(opts: {
  people: { pct: number | null; late: number; name: string }[];
  cur: number | null;
  prev: number | null;
  weakest: { day: string; pct: number; avg: number } | null;
  noun: string;
}) {
  const { people, cur, prev, weakest, noun } = opts;
  const risk = people.filter((p) => signalFor(p.pct, ATTENDANCE_SCALE) === "bad").length;
  const watch = people.filter((p) => signalFor(p.pct, ATTENDANCE_SCALE) === "warn").length;
  const regular = people.filter((p) => signalFor(p.pct, ATTENDANCE_SCALE) === "good").length;
  const perfect = people.filter((p) => p.pct === 100).length;

  const insights: ReportInsight[] = [];
  if (cur !== null && prev !== null && Math.abs(cur - prev) >= 1) {
    insights.push({
      signal: cur > prev ? "good" : "bad",
      title: `Attendance ${cur > prev ? "improved" : "fell"} by ${Math.abs(Math.round((cur - prev) * 10) / 10)} points`,
      detail: `${cur}% this period against ${prev}% in the period before.`,
    });
  }
  if (weakest && weakest.avg - weakest.pct >= 2) {
    insights.push({
      signal: "warn",
      title: `${weakest.day}s are the weakest day`,
      detail: `${weakest.pct}% present on ${weakest.day}s against a ${weakest.avg}% average — worth a reminder before ${weakest.day}.`,
    });
  }
  const lateLeader = [...people].sort((a, b) => b.late - a.late)[0];
  if (lateLeader && lateLeader.late >= 3) {
    const lateTotal = people.reduce((s, p) => s + p.late, 0);
    insights.push({
      signal: "info",
      title: `${plural(lateTotal, "late arrival")} in this period`,
      detail: `${lateLeader.name} was late most often (${lateLeader.late} times).`,
    });
  }
  if (perfect > 0) {
    insights.push({ signal: "good", title: `${plural(perfect, noun)} with perfect attendance`, detail: "Present on every marked day — worth recognising." });
  }

  const distribution: ReportChart = {
    id: "distribution",
    kind: "segments",
    title: "Standing",
    description: `How many ${noun}s fall in each attendance band`,
    unit: noun,
    items: [
      { label: "Regular · 90%+", value: regular, signal: "good" },
      { label: "Watch · 75–90%", value: watch, signal: "warn" },
      { label: "At risk · below 75%", value: risk, signal: "bad" },
    ],
  };
  return { risk, perfect, insights, distribution };
}

export const studentAttendanceReport: ReportDefinition = {
  key: "student-attendance",
  title: "Student Attendance",
  description: "Who is attending, who is slipping, and where the gaps are — by student, class and weekday.",
  answers: ["Which students are below 75%?", "Which class is weakest?", "Is attendance improving?"],
  category: "Students",
  permission: "attendance.student.view",
  filters: [
    { name: "from", label: "From", type: "date", default: "monthStart" },
    { name: "to", label: "To", type: "date", default: "today" },
    { name: "classId", label: "Class", type: "select", source: "classes" },
    { name: "gender", label: "Gender", type: "select", source: "gender" },
    BAND_FILTER,
  ],
  async run({ schoolId, params }) {
    const range = dateRange(params);
    const prevRange = previousRange(range);
    const classId = params.classId || undefined;
    const gender = GENDERS.find((g) => g === params.gender);
    const studentWhere: Prisma.StudentWhereInput = { ...(classId ? { classId } : {}), ...(gender ? { gender } : {}) };
    const scoped = Object.keys(studentWhere).length ? { student: studentWhere } : {};

    const [grouped, daily, prevGrouped] = await Promise.all([
      prisma.studentAttendance.groupBy({
        by: ["studentId", "status"],
        where: { schoolId, date: { gte: range.from, lte: range.to }, ...scoped },
        _count: true,
      }),
      prisma.studentAttendance.groupBy({
        by: ["date", "status"],
        where: { schoolId, date: { gte: range.from, lte: range.to }, ...scoped },
        _count: true,
      }),
      prisma.studentAttendance.groupBy({
        by: ["status"],
        where: { schoolId, date: { gte: prevRange.from, lte: prevRange.to }, ...scoped },
        _count: true,
      }),
    ]);

    const byStudent = new Map<string, AttendanceCounts>();
    for (const g of grouped) {
      const c = byStudent.get(g.studentId) ?? emptyCounts();
      addCount(c, g.status, g._count);
      byStudent.set(g.studentId, c);
    }

    const students = await prisma.student.findMany({
      where: { schoolId, id: { in: [...byStudent.keys()] } },
      include: { class: true, section: true },
    });

    const all = students.map((s) => {
      const c = byStudent.get(s.id)!;
      const pct = percent(c.PRESENT, c.marked);
      return {
        admissionNumber: s.admissionNumber,
        name: fullName(s),
        href: `/students/${s.id}`,
        class: `${s.class.name} ${s.section.name}`,
        className: s.class.name,
        marked: c.marked,
        present: c.PRESENT,
        absent: c.ABSENT,
        late: c.LATE,
        leave: c.LEAVE + c.HALF_DAY,
        pct,
        standing: attendanceStanding(pct),
        _flag: signalFor(pct, ATTENDANCE_SCALE) === "bad" ? 1 : null,
      };
    });
    const rows = all.filter((r) => inBand(r.pct, params.band)).sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101));

    const cur = overall(grouped);
    const prev = overall(prevGrouped);
    const { points, weakest } = dailyAttendance(eachDay(range.from, range.to), daily);
    const shared = sharedAnalysis({ people: all, cur, prev, weakest, noun: "student" });

    // Class (or section, inside one class) comparison.
    const groupKey = (r: (typeof all)[number]) => (classId ? r.class : r.className);
    const groups = new Map<string, { present: number; marked: number; risk: number }>();
    for (const r of all) {
      const g = groups.get(groupKey(r)) ?? { present: 0, marked: 0, risk: 0 };
      g.present += r.present;
      g.marked += r.marked;
      if (r._flag) g.risk += 1;
      groups.set(groupKey(r), g);
    }
    const groupItems = [...groups.entries()]
      .map(([label, g]) => ({ label, value: percent(g.present, g.marked) ?? 0, sublabel: g.risk ? `${g.risk} at risk` : undefined }))
      .sort((a, b) => a.value - b.value);

    const insights: ReportInsight[] = [];
    if (shared.risk > 0) {
      const riskByGroup = new Map<string, number>();
      for (const r of all) if (r._flag) bump(riskByGroup, groupKey(r));
      const [worst, n] = ranked(riskByGroup)[0];
      insights.push({
        signal: "bad",
        title: `${plural(shared.risk, "student")} below 75% attendance`,
        detail: `${worst} has the most (${n}). These families should hear from the class teacher this week.`,
      });
    } else if (all.length > 0) {
      insights.push({ signal: "good", title: "No student is below 75%", detail: "Every student tracked in this period is at or above the minimum." });
    }
    if (groupItems.length >= 2) {
      const lo = groupItems[0];
      const hi = groupItems[groupItems.length - 1];
      if (hi.value - lo.value >= 3) {
        insights.push({
          signal: "warn",
          title: `${lo.label} trails ${hi.label} by ${Math.round((hi.value - lo.value) * 10) / 10} points`,
          detail: `${lo.label} is at ${lo.value}% while ${hi.label} leads at ${hi.value}%.`,
        });
      }
    }
    insights.push(...shared.insights);

    const kpis: ReportKpi[] = [
      {
        label: "Overall attendance",
        value: cur === null ? "—" : `${cur}%`,
        signal: signalFor(cur, ATTENDANCE_SCALE),
        delta: deltaPts(cur, prev, "vs previous period"),
      },
      { label: "Students tracked", value: all.length.toLocaleString("en-IN") },
      { label: "At risk (below 75%)", value: shared.risk.toLocaleString("en-IN"), signal: shared.risk ? "bad" : "good", hint: percent(shared.risk, all.length) !== null ? `${percent(shared.risk, all.length)}% of students` : undefined },
      { label: "Perfect attendance", value: shared.perfect.toLocaleString("en-IN"), hint: "Present every marked day" },
    ];

    return {
      columns: [
        { key: "admissionNumber", label: "Adm. No.", secondary: true },
        { key: "name", label: "Student", linkKey: "href" },
        { key: "class", label: "Class" },
        { key: "marked", label: "Days marked", format: "number", align: "right", secondary: true },
        { key: "present", label: "Present", format: "number", align: "right" },
        { key: "absent", label: "Absent", format: "number", align: "right" },
        { key: "late", label: "Late", format: "number", align: "right" },
        { key: "leave", label: "Leave / half-day", format: "number", align: "right", secondary: true },
        { key: "pct", label: "Attendance", format: "percent", align: "right", meter: true, scale: ATTENDANCE_SCALE },
        { key: "standing", label: "Standing", format: "badge" },
      ],
      rows,
      kpis,
      insights,
      charts: [
        { id: "trend", kind: "trend", title: "Daily attendance", description: "Share of marked students present each school day", format: "percent", points, target: { value: 90, label: "90% goal" }, wide: true },
        { id: "groups", kind: "ranked", title: classId ? "By section" : "By class", description: "Lowest attendance first", format: "percent", max: 100, scale: ATTENDANCE_SCALE, items: groupItems.slice(0, 12) },
        shared.distribution,
      ],
      flagLabel: "At risk only",
      scope: [rangeLabel(range), `Compared with ${rangeLabel(prevRange)}`],
      note: "Attendance % counts only days marked Present. Late and half-day marks are not counted as present.",
    };
  },
};

export const teacherAttendanceReport: ReportDefinition = {
  key: "teacher-attendance",
  title: "Staff Attendance",
  description: "Attendance for teachers (or all staff) with absence patterns, departments and late arrivals.",
  answers: ["Who has the most absences?", "Which department is short-staffed?", "Are Mondays a problem?"],
  category: "Staff",
  permission: "attendance.staff.view",
  filters: [
    { name: "from", label: "From", type: "date", default: "monthStart" },
    { name: "to", label: "To", type: "date", default: "today" },
    {
      name: "scope",
      label: "Staff",
      type: "select",
      placeholder: "Teachers",
      options: [{ value: "all", label: "All staff" }],
    },
    { name: "departmentId", label: "Department", type: "select", source: "departments" },
    BAND_FILTER,
  ],
  async run({ schoolId, params }) {
    const range = dateRange(params);
    const prevRange = previousRange(range);
    const allStaff = params.scope === "all";
    const staffWhere: Prisma.StaffWhereInput = {
      ...(allStaff ? {} : { user: { role: "TEACHER" } }),
      ...(params.departmentId ? { departmentId: params.departmentId } : {}),
    };
    const noun = allStaff ? "staff member" : "teacher";

    const [grouped, daily, prevGrouped] = await Promise.all([
      prisma.staffAttendance.groupBy({
        by: ["staffId", "status"],
        where: { schoolId, date: { gte: range.from, lte: range.to }, staff: staffWhere },
        _count: true,
      }),
      prisma.staffAttendance.groupBy({
        by: ["date", "status"],
        where: { schoolId, date: { gte: range.from, lte: range.to }, staff: staffWhere },
        _count: true,
      }),
      prisma.staffAttendance.groupBy({
        by: ["status"],
        where: { schoolId, date: { gte: prevRange.from, lte: prevRange.to }, staff: staffWhere },
        _count: true,
      }),
    ]);

    const byStaff = new Map<string, AttendanceCounts>();
    for (const g of grouped) {
      const c = byStaff.get(g.staffId) ?? emptyCounts();
      addCount(c, g.status, g._count);
      byStaff.set(g.staffId, c);
    }

    const staff = await prisma.staff.findMany({
      where: { schoolId, id: { in: [...byStaff.keys()] } },
      include: { department: { select: { name: true } } },
    });

    const all = staff.map((s) => {
      const c = byStaff.get(s.id)!;
      const pct = percent(c.PRESENT, c.marked);
      return {
        employeeId: s.employeeId,
        name: fullName(s),
        href: `/staff/${s.id}`,
        designation: s.designation,
        department: s.department?.name ?? "No department",
        marked: c.marked,
        present: c.PRESENT,
        absent: c.ABSENT,
        late: c.LATE,
        leave: c.LEAVE + c.HALF_DAY,
        pct,
        standing: attendanceStanding(pct),
        _flag: signalFor(pct, ATTENDANCE_SCALE) === "bad" ? 1 : null,
      };
    });
    const rows = all.filter((r) => inBand(r.pct, params.band)).sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101));

    const cur = overall(grouped);
    const prev = overall(prevGrouped);
    const { points, weakest } = dailyAttendance(eachDay(range.from, range.to), daily);
    const shared = sharedAnalysis({ people: all, cur, prev, weakest, noun });

    const depts = new Map<string, { present: number; marked: number; n: number }>();
    for (const r of all) {
      const d = depts.get(r.department) ?? { present: 0, marked: 0, n: 0 };
      d.present += r.present;
      d.marked += r.marked;
      d.n += 1;
      depts.set(r.department, d);
    }
    const deptItems = [...depts.entries()]
      .map(([label, d]) => ({ label, value: percent(d.present, d.marked) ?? 0, sublabel: plural(d.n, "person", "people") }))
      .sort((a, b) => a.value - b.value);

    const totalAbsent = all.reduce((s, r) => s + r.absent, 0);
    const mostAbsent = [...all].sort((a, b) => b.absent - a.absent)[0];
    const insights: ReportInsight[] = [];
    if (mostAbsent && mostAbsent.absent >= 2) {
      insights.push({
        signal: mostAbsent.absent >= 4 ? "bad" : "warn",
        title: `${mostAbsent.name} was absent ${mostAbsent.absent} days`,
        detail: `The most of any ${noun} this period — check whether leave was applied for.`,
        action: { label: "Open profile", href: mostAbsent.href },
      });
    }
    if (shared.risk > 0) {
      insights.push({ signal: "bad", title: `${plural(shared.risk, noun)} below 75% attendance`, detail: "Classes are likely being covered by substitutes; review cover arrangements." });
    }
    insights.push(...shared.insights);

    const kpis: ReportKpi[] = [
      { label: "Overall attendance", value: cur === null ? "—" : `${cur}%`, signal: signalFor(cur, ATTENDANCE_SCALE), delta: deltaPts(cur, prev, "vs previous period") },
      { label: allStaff ? "Staff tracked" : "Teachers tracked", value: all.length.toLocaleString("en-IN") },
      { label: "Days absent", value: totalAbsent.toLocaleString("en-IN"), hint: all.length ? `${Math.round((totalAbsent / all.length) * 10) / 10} per person` : undefined },
      { label: "Below 75%", value: shared.risk.toLocaleString("en-IN"), signal: shared.risk ? "bad" : "good" },
    ];

    return {
      columns: [
        { key: "employeeId", label: "Emp. ID", secondary: true },
        { key: "name", label: allStaff ? "Staff" : "Teacher", linkKey: "href" },
        { key: "designation", label: "Designation", secondary: true },
        { key: "department", label: "Department" },
        { key: "present", label: "Present", format: "number", align: "right" },
        { key: "absent", label: "Absent", format: "number", align: "right" },
        { key: "late", label: "Late", format: "number", align: "right" },
        { key: "leave", label: "Leave / half-day", format: "number", align: "right", secondary: true },
        { key: "pct", label: "Attendance", format: "percent", align: "right", meter: true, scale: ATTENDANCE_SCALE },
        { key: "standing", label: "Standing", format: "badge" },
      ],
      rows,
      kpis,
      insights,
      charts: [
        { id: "trend", kind: "trend", title: "Daily attendance", description: `Share of ${noun}s present each working day`, format: "percent", points, target: { value: 90, label: "90% goal" }, wide: true },
        { id: "departments", kind: "ranked", title: "By department", description: "Lowest attendance first", format: "percent", max: 100, scale: ATTENDANCE_SCALE, items: deptItems.slice(0, 12) },
        shared.distribution,
      ],
      flagLabel: "Below 75% only",
      scope: [rangeLabel(range), allStaff ? "All staff" : "Teachers only"],
      note: "Attendance % counts only days marked Present.",
    };
  },
};
