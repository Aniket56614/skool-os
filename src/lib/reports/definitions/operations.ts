import "server-only";

import type { LeaveRequestStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  addDaysUtc,
  bucketer,
  bump,
  dateRange,
  deltaPts,
  deltaRel,
  fullName,
  isoDay,
  percent,
  plural,
  previousRange,
  rangeLabel,
  ranked,
  round1,
  signalFor,
  todayUtc,
} from "../helpers";
import type { CellScale, ReportInsight, ReportDefinition } from "../types";

const LEAVE_STATUSES: LeaveRequestStatus[] = ["PENDING", "APPROVED", "REJECTED", "CANCELLED"];

export const teacherWorkloadReport: ReportDefinition = {
  key: "teacher-workload",
  title: "Teacher Workload",
  description: "Periods, sections, class-teacher duties and open tasks per teacher — and whether the load is fair.",
  answers: ["Who is overloaded?", "Who has spare periods for cover?", "Is the timetable balanced?"],
  category: "Staff",
  permission: "attendance.staff.view",
  filters: [
    { name: "departmentId", label: "Department", type: "select", source: "departments" },
    {
      name: "load",
      label: "Load",
      type: "select",
      options: [
        { value: "Heavy", label: "Heavy (20%+ above avg.)" },
        { value: "Balanced", label: "Balanced" },
        { value: "Light", label: "Light (20%+ below avg.)" },
      ],
    },
  ],
  async run({ schoolId, params, academicYearId }) {
    const [teachers, slotCounts, sectionPairs, openTasks] = await Promise.all([
      prisma.staff.findMany({
        where: {
          schoolId,
          employmentStatus: "ACTIVE",
          user: { role: "TEACHER" },
          ...(params.departmentId ? { departmentId: params.departmentId } : {}),
        },
        include: {
          department: { select: { name: true } },
          subjects: { include: { subject: { select: { name: true } } } },
          classTeacherOf: { include: { class: { select: { name: true } } } },
        },
        orderBy: { firstName: "asc" },
      }),
      academicYearId
        ? prisma.timetableSlot.groupBy({ by: ["staffId"], where: { schoolId, academicYearId }, _count: true })
        : Promise.resolve([]),
      academicYearId
        ? prisma.timetableSlot.groupBy({ by: ["staffId", "sectionId"], where: { schoolId, academicYearId } })
        : Promise.resolve([]),
      prisma.task.groupBy({
        by: ["assignedToId"],
        where: { schoolId, assignedToId: { not: null }, status: { notIn: ["APPROVED", "REJECTED", "DONE"] } },
        _count: true,
      }),
    ]);

    const periods = new Map(slotCounts.map((s) => [s.staffId, s._count]));
    const sections = new Map<string, number>();
    for (const p of sectionPairs) bump(sections, p.staffId);
    const tasks = new Map(openTasks.map((t) => [t.assignedToId, t._count]));

    const avg = teachers.length ? teachers.reduce((s, t) => s + (periods.get(t.id) ?? 0), 0) / teachers.length : 0;
    const all = teachers.map((t) => {
      const p = periods.get(t.id) ?? 0;
      const vs = avg > 0 ? Math.round(((p - avg) / avg) * 100) : null;
      const load = vs === null ? "Balanced" : vs >= 20 ? "Heavy" : vs <= -20 ? "Light" : "Balanced";
      return {
        employeeId: t.employeeId,
        name: fullName(t),
        href: `/staff/${t.id}`,
        department: t.department?.name ?? null,
        subjects: t.subjects.map((s) => s.subject.name).join(", "),
        periods: p,
        sections: sections.get(t.id) ?? 0,
        classTeacherOf: t.classTeacherOf.map((s) => `${s.class.name} ${s.name}`).join(", "),
        openTasks: tasks.get(t.userId) ?? 0,
        vsAvg: vs,
        load,
        _flag: load === "Heavy" ? 1 : null,
      };
    });
    const rows = all.filter((r) => !params.load || r.load === params.load).sort((a, b) => b.periods - a.periods);

    const counts = { Heavy: 0, Balanced: 0, Light: 0 };
    for (const r of all) counts[r.load as keyof typeof counts] += 1;
    const idle = all.filter((r) => r.periods === 0);
    const byPeriods = [...all].sort((a, b) => b.periods - a.periods);

    const insights: ReportInsight[] = [];
    if (byPeriods.length >= 2 && byPeriods[0].periods > 0) {
      const hi = byPeriods[0];
      const lo = byPeriods.filter((r) => r.periods > 0).at(-1)!;
      insights.push({
        signal: hi.periods - lo.periods >= 10 ? "warn" : "good",
        title: `Loads range from ${lo.periods} to ${hi.periods} periods a week`,
        detail: `${hi.name} carries the most; ${lo.name} the least. ${hi.periods - lo.periods >= 10 ? "Moving a few periods would even this out." : "The spread is reasonable."}`,
      });
    }
    if (counts.Heavy) {
      insights.push({ signal: "warn", title: `${plural(counts.Heavy, "teacher")} 20%+ above the average load`, detail: "Avoid giving them cover duties and new tasks this week." });
    }
    if (counts.Light) {
      insights.push({ signal: "info", title: `${plural(counts.Light, "teacher")} with spare capacity`, detail: "First choices for substitution and cover periods." });
    }
    if (idle.length) {
      insights.push({ signal: "warn", title: `${plural(idle.length, "teacher")} with no timetabled periods`, detail: idle.slice(0, 5).map((r) => r.name).join(", ") });
    }
    const taskHeavy = [...all].sort((a, b) => b.openTasks - a.openTasks)[0];
    if (taskHeavy && taskHeavy.openTasks >= 3) {
      insights.push({ signal: "info", title: `${taskHeavy.name} has ${taskHeavy.openTasks} open tasks`, detail: "The most of any teacher." });
    }

    return {
      columns: [
        { key: "employeeId", label: "Emp. ID", secondary: true },
        { key: "name", label: "Teacher", linkKey: "href" },
        { key: "department", label: "Department", secondary: true },
        { key: "subjects", label: "Subjects", secondary: true },
        { key: "periods", label: "Periods / week", format: "number", align: "right" },
        { key: "sections", label: "Sections", format: "number", align: "right" },
        { key: "classTeacherOf", label: "Class teacher of" },
        { key: "openTasks", label: "Open tasks", format: "number", align: "right" },
        { key: "vsAvg", label: "vs avg. (%)", format: "number", align: "right" },
        { key: "load", label: "Load", format: "badge" },
      ],
      rows,
      kpis: [
        { label: "Teachers", value: all.length.toLocaleString("en-IN") },
        { label: "Average load", value: `${round1(avg)}`, hint: "Periods per week" },
        { label: "Heavy load", value: counts.Heavy.toLocaleString("en-IN"), signal: counts.Heavy ? "warn" : "good", hint: "20%+ above average" },
        { label: "Spare capacity", value: counts.Light.toLocaleString("en-IN"), hint: "20%+ below average" },
      ],
      insights,
      charts: [
        {
          id: "periods",
          kind: "ranked",
          title: "Periods per week",
          description: `Heaviest first · average ${round1(avg)}`,
          format: "number",
          wide: true,
          items: byPeriods.slice(0, 15).map((r) => ({ label: r.name, value: r.periods, sublabel: r.subjects || undefined, href: r.href })),
        },
        {
          id: "balance",
          kind: "segments",
          title: "Load balance",
          unit: "teacher",
          items: [
            { label: "Light", value: counts.Light, signal: "info" },
            { label: "Balanced", value: counts.Balanced, signal: "good" },
            { label: "Heavy", value: counts.Heavy, signal: "warn" },
          ],
        },
      ],
      flagLabel: "Heavy load only",
      scope: ["Current academic year timetable", "Active teachers"],
      note: "Periods per week are counted from the current academic year's timetable. Heavy and light are relative to the average of the teachers shown.",
    };
  },
};

export const leaveReport: ReportDefinition = {
  key: "leave",
  title: "Staff Leave",
  description: "Leave taken and requested in a period — pending approvals, leave types, and patterns worth noticing.",
  answers: ["Which requests are waiting on me?", "Who has taken the most leave?", "Is leave clustering around weekends?"],
  category: "Staff",
  permission: "leave.approve",
  filters: [
    { name: "from", label: "From", type: "date", default: "monthStart" },
    { name: "to", label: "To", type: "date", default: "today" },
    { name: "status", label: "Status", type: "select", source: "leaveStatus" },
    { name: "leaveTypeId", label: "Leave type", type: "select", source: "leaveTypes" },
    { name: "departmentId", label: "Department", type: "select", source: "departments" },
  ],
  async run({ schoolId, params }) {
    const range = dateRange(params);
    const prevRange = previousRange(range);
    const today = todayUtc();
    const status = LEAVE_STATUSES.find((s) => s === params.status);
    const base: Prisma.LeaveRequestWhereInput = {
      schoolId,
      ...(status ? { status } : {}),
      ...(params.leaveTypeId ? { leaveTypeId: params.leaveTypeId } : {}),
      ...(params.departmentId ? { staff: { departmentId: params.departmentId } } : {}),
    };

    const [requests, prevCount, onLeaveToday] = await Promise.all([
      prisma.leaveRequest.findMany({
        where: { ...base, startDate: { lte: range.to }, endDate: { gte: range.from } },
        include: { staff: { include: { department: { select: { name: true } } } }, leaveType: true },
        orderBy: { startDate: "desc" },
      }),
      prisma.leaveRequest.count({ where: { ...base, startDate: { lte: prevRange.to }, endDate: { gte: prevRange.from } } }),
      prisma.leaveRequest.count({ where: { schoolId, status: "APPROVED", startDate: { lte: today }, endDate: { gte: today } } }),
    ]);

    const approved = requests.filter((r) => r.status === "APPROVED");
    const approvedDays = approved.reduce((s, r) => s + r.days, 0);
    const pending = requests.filter((r) => r.status === "PENDING");
    const stalePending = pending.filter((r) => r.createdAt < addDaysUtc(today, -3));
    const decided = requests.filter((r) => r.status === "APPROVED" || r.status === "REJECTED");

    const byType = new Map<string, number>();
    const byStatus = new Map<string, number>();
    const byPerson = new Map<string, number>();
    const { keyOf, buckets, unit } = bucketer(range);
    const byBucket = new Map<string, number>();
    for (const r of requests) {
      bump(byStatus, r.status);
      if (r.status === "APPROVED" || r.status === "PENDING") bump(byType, r.leaveType.name, r.days);
      if (r.status === "APPROVED") {
        bump(byPerson, fullName(r.staff), r.days);
        if (r.startDate >= range.from) bump(byBucket, keyOf(r.startDate), r.days);
      }
    }

    const insights: ReportInsight[] = [];
    if (stalePending.length) {
      insights.push({
        signal: "bad",
        title: `${plural(stalePending.length, "request")} waiting more than 3 days`,
        detail: "Staff are waiting on a decision. Review them from the Leave page.",
        action: { label: "Open leave requests", href: "/leave" },
      });
    } else if (pending.length) {
      insights.push({ signal: "warn", title: `${plural(pending.length, "request")} awaiting a decision`, detail: "All raised in the last 3 days.", action: { label: "Open leave requests", href: "/leave" } });
    }
    if (byPerson.size) {
      const [who, days] = ranked(byPerson)[0];
      if (days >= 3) insights.push({ signal: "info", title: `${who} took the most leave`, detail: `${plural(days, "approved day")} in this period.` });
    }
    const bridging = approved.filter((r) => r.startDate.getUTCDay() === 1 || r.endDate.getUTCDay() === 5);
    if (approved.length >= 5 && bridging.length / approved.length >= 0.5) {
      insights.push({
        signal: "warn",
        title: `${percent(bridging.length, approved.length)}% of leave touches a weekend`,
        detail: "Starts on a Monday or ends on a Friday. Worth watching if it keeps repeating for the same people.",
      });
    }
    if (byType.size) {
      const [t, d] = ranked(byType)[0];
      insights.push({ signal: "neutral", title: `${t} is the most used leave type`, detail: `${plural(d, "day")} approved or pending.` });
    }

    return {
      columns: [
        { key: "employeeId", label: "Emp. ID", secondary: true },
        { key: "name", label: "Staff", linkKey: "href" },
        { key: "department", label: "Department", secondary: true },
        { key: "type", label: "Leave type" },
        { key: "start", label: "From", format: "date" },
        { key: "end", label: "To", format: "date" },
        { key: "days", label: "Days", format: "number", align: "right" },
        { key: "applied", label: "Applied", format: "date", secondary: true },
        { key: "status", label: "Status", format: "badge" },
        { key: "reason", label: "Reason", secondary: true },
      ],
      rows: requests.map((r) => ({
        employeeId: r.staff.employeeId,
        name: fullName(r.staff),
        href: `/staff/${r.staffId}`,
        department: r.staff.department?.name ?? null,
        type: r.leaveType.name,
        start: isoDay(r.startDate),
        end: isoDay(r.endDate),
        days: r.days,
        applied: isoDay(r.createdAt),
        status: r.status,
        reason: r.reason,
        _flag: r.status === "PENDING" ? 1 : null,
      })),
      totals: { employeeId: "Total", days: requests.reduce((s, r) => s + r.days, 0) },
      kpis: [
        { label: "Requests", value: requests.length.toLocaleString("en-IN"), delta: deltaRel(requests.length, prevCount, "vs previous period", null) },
        { label: "Approved days", value: approvedDays.toLocaleString("en-IN") },
        { label: "Awaiting decision", value: pending.length.toLocaleString("en-IN"), signal: stalePending.length ? "bad" : pending.length ? "warn" : "good" },
        {
          label: "On leave today",
          value: onLeaveToday.toLocaleString("en-IN"),
          hint: decided.length ? `${percent(approved.length, decided.length)}% of decided requests approved` : undefined,
        },
      ],
      insights,
      charts: [
        {
          id: "days",
          kind: "columns",
          title: unit === "day" ? "Approved leave days by start date" : `Approved leave days by ${unit}`,
          format: "number",
          wide: true,
          points: buckets.map((b) => ({ label: b.label, value: byBucket.get(b.key) ?? 0 })),
        },
        {
          id: "types",
          kind: "ranked",
          title: "Days by leave type",
          description: "Approved and pending",
          format: "number",
          items: ranked(byType).map(([label, value]) => ({ label, value })),
        },
        {
          id: "status",
          kind: "segments",
          title: "Requests by status",
          unit: "request",
          items: [
            { label: "Approved", value: byStatus.get("APPROVED") ?? 0, signal: "good" },
            { label: "Pending", value: byStatus.get("PENDING") ?? 0, signal: "warn" },
            { label: "Rejected", value: byStatus.get("REJECTED") ?? 0, signal: "bad" },
            { label: "Cancelled", value: byStatus.get("CANCELLED") ?? 0, signal: "neutral" },
          ],
        },
      ],
      flagLabel: "Pending only",
      scope: [rangeLabel(range), "Requests overlapping the period"],
    };
  },
};

const SUBMISSION_SCALE: CellScale = { good: 80, warn: 60 };

export const homeworkReport: ReportDefinition = {
  key: "homework",
  title: "Homework Completion",
  description: "Homework due in a period with submission rates — by assignment, subject, class and teacher.",
  answers: ["Which classes are not submitting?", "Which subjects get ignored?", "Who sets the most homework?"],
  category: "Academics",
  permission: "homework.manage",
  filters: [
    { name: "from", label: "Due from", type: "date", default: "monthStart" },
    { name: "to", label: "Due to", type: "date", default: "today" },
    { name: "classId", label: "Class", type: "select", source: "classes" },
    { name: "subjectId", label: "Subject", type: "select", source: "subjects" },
    { name: "low", label: "Submission", type: "select", options: [{ value: "yes", label: "Below 60% only" }] },
  ],
  async run({ schoolId, params }) {
    const range = dateRange(params);
    const prevRange = previousRange(range);
    const scope: Prisma.HomeworkWhereInput = {
      schoolId,
      ...(params.classId ? { section: { classId: params.classId } } : {}),
      ...(params.subjectId ? { subjectId: params.subjectId } : {}),
    };

    const [homework, prevHomework, sectionSizes] = await Promise.all([
      prisma.homework.findMany({
        where: { ...scope, dueDate: { gte: range.from, lte: range.to } },
        include: {
          section: { include: { class: true } },
          subject: true,
          createdBy: { select: { email: true, staff: { select: { firstName: true, lastName: true } } } },
          submissions: { where: { submittedAt: { not: null } }, select: { id: true } },
        },
        orderBy: { dueDate: "desc" },
      }),
      prisma.homework.findMany({
        where: { ...scope, dueDate: { gte: prevRange.from, lte: prevRange.to } },
        select: { sectionId: true, _count: { select: { submissions: { where: { submittedAt: { not: null } } } } } },
      }),
      prisma.student.groupBy({ by: ["sectionId"], where: { schoolId, status: "ACTIVE" }, _count: true }),
    ]);
    const sizes = new Map(sectionSizes.map((s) => [s.sectionId, s._count]));

    const all = homework.map((h) => {
      const size = sizes.get(h.sectionId) ?? 0;
      const submitted = Math.min(h.submissions.length, size || h.submissions.length);
      const rate = percent(submitted, size);
      return {
        due: isoDay(h.dueDate),
        title: h.title,
        class: `${h.section.class.name} ${h.section.name}`,
        className: h.section.class.name,
        subject: h.subject.name,
        setBy: h.createdBy.staff ? fullName(h.createdBy.staff) : h.createdBy.email,
        submitted,
        classSize: size,
        missing: Math.max(0, size - submitted),
        rate,
        _flag: rate !== null && rate < SUBMISSION_SCALE.warn ? 1 : null,
      };
    });
    const rows = params.low === "yes" ? all.filter((r) => r._flag) : all;

    const totalSize = all.reduce((s, r) => s + r.classSize, 0);
    const totalSubmitted = all.reduce((s, r) => s + r.submitted, 0);
    const rate = percent(totalSubmitted, totalSize);
    const prevRate = percent(
      prevHomework.reduce((s, h) => s + h._count.submissions, 0),
      prevHomework.reduce((s, h) => s + (sizes.get(h.sectionId) ?? 0), 0)
    );
    const low = all.filter((r) => r._flag).length;

    const agg = (key: "subject" | "className") => {
      const m = new Map<string, { s: number; n: number; count: number }>();
      for (const r of all) {
        const g = m.get(r[key]) ?? { s: 0, n: 0, count: 0 };
        g.s += r.submitted;
        g.n += r.classSize;
        g.count += 1;
        m.set(r[key], g);
      }
      return [...m.entries()]
        .map(([label, g]) => ({ label, value: percent(g.s, g.n) ?? 0, sublabel: plural(g.count, "task") }))
        .sort((a, b) => a.value - b.value);
    };
    const subjects = agg("subject");
    const classes = agg("className");
    const setters = new Map<string, number>();
    for (const r of all) bump(setters, r.setBy);
    const { keyOf, buckets, unit } = bucketer(range);
    const perBucket = new Map<string, number>();
    for (const h of homework) bump(perBucket, keyOf(h.dueDate));

    const insights: ReportInsight[] = [];
    if (subjects.length >= 2) {
      insights.push({
        signal: signalFor(subjects[0].value, SUBMISSION_SCALE) === "good" ? "info" : "warn",
        title: `${subjects[0].label} has the lowest submission rate`,
        detail: `${subjects[0].value}% submitted, against ${subjects[subjects.length - 1].value}% for ${subjects[subjects.length - 1].label}.`,
      });
    }
    if (classes.length >= 2 && !params.classId) {
      insights.push({
        signal: signalFor(classes[0].value, SUBMISSION_SCALE) === "good" ? "info" : "warn",
        title: `${classes[0].label} submits least`,
        detail: `${classes[0].value}% of homework handed in. A note to parents may help.`,
      });
    }
    if (low) {
      insights.push({ signal: "bad", title: `${plural(low, "assignment")} under 60% submission`, detail: "Filter with “Below 60% only” to follow up assignment by assignment." });
    }
    if (setters.size) {
      const [who, n] = ranked(setters)[0];
      insights.push({ signal: "neutral", title: `${who} set the most homework`, detail: `${plural(n, "assignment")} due in this period.` });
    }

    return {
      columns: [
        { key: "due", label: "Due", format: "date" },
        { key: "title", label: "Homework" },
        { key: "class", label: "Class" },
        { key: "subject", label: "Subject" },
        { key: "setBy", label: "Set by", secondary: true },
        { key: "submitted", label: "Submitted", format: "number", align: "right" },
        { key: "missing", label: "Missing", format: "number", align: "right" },
        { key: "rate", label: "Submission", format: "percent", align: "right", meter: true, scale: SUBMISSION_SCALE },
      ],
      rows,
      kpis: [
        { label: "Assignments", value: all.length.toLocaleString("en-IN"), delta: deltaRel(all.length, prevHomework.length, "vs previous period", null) },
        { label: "Submission rate", value: rate === null ? "—" : `${rate}%`, signal: signalFor(rate, SUBMISSION_SCALE), delta: deltaPts(rate, prevRate, "vs previous period") },
        { label: "Missing submissions", value: (totalSize - totalSubmitted).toLocaleString("en-IN") },
        { label: "Below 60%", value: low.toLocaleString("en-IN"), signal: low ? "bad" : "good", hint: "Assignments" },
      ],
      insights,
      charts: [
        { id: "subjects", kind: "ranked", title: "Submission by subject", description: "Lowest first", format: "percent", max: 100, scale: SUBMISSION_SCALE, items: subjects.slice(0, 12) },
        { id: "classes", kind: "ranked", title: "Submission by class", description: "Lowest first", format: "percent", max: 100, scale: SUBMISSION_SCALE, items: classes.slice(0, 12) },
        {
          id: "volume",
          kind: "columns",
          title: `Assignments due per ${unit}`,
          format: "number",
          wide: true,
          points: buckets.map((b) => ({ label: b.label, value: perBucket.get(b.key) ?? 0 })),
        },
      ],
      flagLabel: "Below 60% only",
      scope: [rangeLabel(range), `Compared with ${rangeLabel(prevRange)}`],
      note: "Class size is the number of active students in the section today.",
    };
  },
};
