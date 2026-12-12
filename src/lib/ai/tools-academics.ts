import "server-only";

import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { roleCan, STAFF_ROLES } from "@/lib/rbac";
import { markingScope, canMarkPaper } from "@/lib/exam-access";
import { WEEKDAY_LABELS } from "@/lib/weekdays";
import {
  MAX_LIST,
  type Ctx,
  tool,
  staffCan,
  anyoneCan,
  familyRole,
  classParams,
  classSchema,
  dateSchema,
  parseDate,
  daysBefore,
  daysAfter,
  iso,
  round1,
  pct,
  fullName,
  classLabel,
  nameWhere,
  resolveClassFilter,
  attendanceSectionScope,
  teachingPairs,
  currentAcademicYearId,
  linkedStudents,
  attendedScore,
} from "./toolkit";

// ---------------------------------------------------------------------------
// Attendance, timetable, homework, exams, syllabus and notices
// ---------------------------------------------------------------------------

const attendanceReport = tool({
  name: "attendance_report",
  description:
    "Student attendance over a date range (or a single past date), optionally for one class/section: day-by-day totals and percentage, a per-section breakdown, and — for a single day — the absent students. Use for trends ('this week', 'last month'), a specific date, or one class.",
  parameters: {
    type: "object",
    properties: {
      from: { type: "string", description: "YYYY-MM-DD. Default 6 days before 'to'." },
      to: { type: "string", description: "YYYY-MM-DD. Default today." },
      ...classParams,
    },
    additionalProperties: false,
  },
  schema: z.object({ from: dateSchema.optional(), to: dateSchema.optional(), ...classSchema }),
  available: staffCan("attendance.student.view"),
  async run(ctx, { from, to, ...args }) {
    const end = to ? parseDate(to) : ctx.today;
    const start = from ? parseDate(from) : daysBefore(end, 6);
    if (start > end) return { error: "'from' is after 'to'." };
    if (end.getTime() - start.getTime() > 92 * 86_400_000) return { error: "Please ask for at most about three months at a time." };
    const filter = await resolveClassFilter(ctx, args);
    if (filter && "error" in filter) return filter;
    const scope = await attendanceSectionScope(ctx);
    const where: Prisma.StudentAttendanceWhereInput = {
      schoolId: ctx.schoolId,
      date: { gte: start, lte: end },
      ...scope,
      ...(filter ? { section: { classId: filter.classId }, ...(filter.sectionId ? { sectionId: filter.sectionId } : {}) } : {}),
    };
    if (filter?.sectionId && scope.sectionId) where.sectionId = { in: scope.sectionId.in.filter((id) => id === filter.sectionId) };

    const [byDay, bySection] = await Promise.all([
      prisma.studentAttendance.groupBy({ by: ["date", "status"], where, _count: true }),
      prisma.studentAttendance.groupBy({ by: ["sectionId", "status"], where, _count: true }),
    ]);
    const tally = <K extends string>(rows: ({ status: string; _count: number } & Record<K, unknown>)[], key: K) => {
      const m = new Map<string, { marked: number; attended: number; absent: number; late: number }>();
      for (const r of rows) {
        const k = r[key] instanceof Date ? iso(r[key] as Date) : String(r[key]);
        const e = m.get(k) ?? { marked: 0, attended: 0, absent: 0, late: 0 };
        e.marked += r._count;
        e.attended += attendedScore(r.status) * r._count;
        if (r.status === "ABSENT") e.absent += r._count;
        if (r.status === "LATE") e.late += r._count;
        m.set(k, e);
      }
      return m;
    };
    const days = tally(byDay, "date");
    const secs = tally(bySection, "sectionId");
    const sectionRows = await prisma.section.findMany({ where: { id: { in: [...secs.keys()] } }, include: { class: true } });
    const total = [...days.values()].reduce((a, e) => ({ marked: a.marked + e.marked, attended: a.attended + e.attended }), { marked: 0, attended: 0 });

    const singleDay = iso(start) === iso(end);
    const absentees = singleDay
      ? await prisma.studentAttendance.findMany({
          where: { ...where, status: "ABSENT" },
          include: { student: { include: { class: true, section: true } } },
          orderBy: [{ student: { class: { order: "asc" } } }, { student: { section: { name: "asc" } } }, { student: { firstName: "asc" } }],
          take: MAX_LIST,
        })
      : null;

    return {
      from: iso(start),
      to: iso(end),
      scope: [filter?.label ?? "all classes", ctx.session.role === "TEACHER" ? "(your class-teacher sections only)" : ""].join(" ").trim(),
      overallPercent: pct(total.attended, total.marked),
      recordsMarked: total.marked,
      note: total.marked === 0 ? "No attendance was marked in this range for this scope." : undefined,
      daily: [...days.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, e]) => ({ date, day: WEEKDAY_LABELS[parseDate(date).getUTCDay()], marked: e.marked, absent: e.absent, late: e.late, percent: pct(e.attended, e.marked) })),
      bySection: sectionRows
        .map((s) => {
          const e = secs.get(s.id)!;
          return { class: `${s.class.name} ${s.name}`, percent: pct(e.attended, e.marked), absences: e.absent };
        })
        .sort((a, b) => (a.percent ?? 101) - (b.percent ?? 101)),
      absentStudents: absentees?.map((a) => ({ name: fullName(a.student), class: classLabel(a.student) })),
    };
  },
});

function parseDay(day: string | undefined, today: Date): number | null {
  if (!day) return null;
  const d = day.trim().toLowerCase();
  if (d === "today") return today.getUTCDay();
  if (d === "tomorrow") return daysAfter(today, 1).getUTCDay();
  const idx = WEEKDAY_LABELS.findIndex((w) => w.toLowerCase().startsWith(d.slice(0, 3)));
  return idx >= 0 ? idx : null;
}

const timetable = tool({
  name: "timetable",
  description:
    "The weekly timetable (period, time, subject, teacher, room) for a class section or for a teacher, optionally for one day. Teachers asking about 'my timetable' or 'my classes today' get their own; students always get their own section.",
  parameters: {
    type: "object",
    properties: {
      ...classParams,
      teacher: { type: "string", description: "Teacher's name, to get that teacher's timetable." },
      mine: { type: "boolean", description: "The current user's own timetable." },
      day: { type: "string", description: "Weekday name, 'today' or 'tomorrow'. Omit for the whole week." },
    },
    additionalProperties: false,
  },
  schema: z.object({ ...classSchema, teacher: z.string().trim().max(60).optional(), mine: z.boolean().default(false), day: z.string().trim().max(20).optional() }),
  available: anyoneCan("timetable.view"),
  async run(ctx, { teacher, mine, day, ...args }) {
    const yearId = await currentAcademicYearId(ctx.schoolId);
    if (!yearId) return { note: "No academic year is set up yet." };
    const dayOfWeek = parseDay(day, ctx.today);
    if (day && dayOfWeek === null) return { error: `Unrecognised day "${day}".` };

    let where: Prisma.TimetableSlotWhereInput;
    let label: string;
    let byTeacher = false;
    if (ctx.session.role === "STUDENT") {
      const me = await prisma.student.findFirst({ where: { userId: ctx.session.userId, schoolId: ctx.schoolId }, include: { class: true, section: true } });
      if (!me) return { note: "No student record is linked to your account." };
      where = { sectionId: me.sectionId };
      label = classLabel(me);
    } else if (teacher || ((mine || !args.class) && ctx.session.staffId)) {
      let staffId = ctx.session.staffId;
      label = "your timetable";
      if (teacher && !mine) {
        const found = await prisma.staff.findMany({ where: { schoolId: ctx.schoolId, employmentStatus: "ACTIVE", ...nameWhere(teacher) }, take: 6 });
        if (found.length === 0) return { note: `No staff member matches "${teacher}".` };
        if (found.length > 1) return { note: "Several staff match; ask which one.", matches: found.map(fullName) };
        staffId = found[0].id;
        label = `${fullName(found[0])}'s timetable`;
      }
      where = { staffId: staffId ?? "none" };
      byTeacher = true;
    } else {
      const filter = await resolveClassFilter(ctx, args);
      if (!filter) return { error: "Say which class and section, or which teacher." };
      if ("error" in filter) return filter;
      if (!filter.sectionId) return { error: `Which section of ${filter.label}?` };
      where = { sectionId: filter.sectionId };
      label = filter.label;
    }

    const slots = await prisma.timetableSlot.findMany({
      where: { schoolId: ctx.schoolId, academicYearId: yearId, ...where, ...(dayOfWeek !== null ? { dayOfWeek } : {}) },
      include: { period: true, subject: true, staff: true, room: true, section: { include: { class: true } } },
      orderBy: [{ dayOfWeek: "asc" }, { period: { order: "asc" } }],
    });
    const days = new Map<string, unknown[]>();
    for (const s of slots) {
      const key = WEEKDAY_LABELS[s.dayOfWeek];
      days.set(key, [
        ...(days.get(key) ?? []),
        {
          period: s.period.name,
          time: `${s.period.startTime}-${s.period.endTime}`,
          subject: s.subject.name,
          ...(byTeacher ? { class: `${s.section.class.name} ${s.section.name}` } : { teacher: fullName(s.staff) }),
          room: s.room?.name ?? null,
        },
      ]);
    }
    return {
      timetableFor: label,
      day: dayOfWeek !== null ? WEEKDAY_LABELS[dayOfWeek] : "whole week",
      note: slots.length === 0 ? "No periods are scheduled for this." : undefined,
      days: Object.fromEntries(days),
    };
  },
});

const homeworkOverview = tool({
  name: "homework_overview",
  description:
    "Homework set for classes, with how many students submitted and how many submissions still need reviewing. Teachers see the homework they set. Use for 'which homework has the lowest submission rate', 'homework due this week', 'homework given to 7B'.",
  parameters: {
    type: "object",
    properties: {
      ...classParams,
      subject: { type: "string", description: "Subject name or part of it." },
      from: { type: "string", description: "Earliest due date, YYYY-MM-DD. Default 14 days ago." },
      to: { type: "string", description: "Latest due date, YYYY-MM-DD. Default 14 days from now." },
      sort: { type: "string", enum: ["due_date", "lowest_submission"], description: "Default due_date." },
    },
    additionalProperties: false,
  },
  schema: z.object({
    ...classSchema,
    subject: z.string().trim().max(60).optional(),
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    sort: z.enum(["due_date", "lowest_submission"]).default("due_date"),
  }),
  available: staffCan("homework.view"),
  async run(ctx, { subject, from, to, sort, ...args }) {
    const filter = await resolveClassFilter(ctx, args);
    if (filter && "error" in filter) return filter;
    const homework = await prisma.homework.findMany({
      where: {
        schoolId: ctx.schoolId,
        // Same scope as the Homework page: teachers see what they set.
        ...(ctx.session.role === "TEACHER" ? { createdById: ctx.session.userId } : {}),
        dueDate: { gte: from ? parseDate(from) : daysBefore(ctx.today, 14), lte: to ? parseDate(to) : daysAfter(ctx.today, 14) },
        ...(filter ? { section: { classId: filter.classId }, ...(filter.sectionId ? { sectionId: filter.sectionId } : {}) } : {}),
        ...(subject ? { subject: { name: { contains: subject, mode: "insensitive" } } } : {}),
      },
      include: {
        subject: true,
        section: { include: { class: true, _count: { select: { students: { where: { status: "ACTIVE" } } } } } },
        submissions: { where: { submittedAt: { not: null } }, select: { reviewedAt: true } },
      },
      orderBy: { dueDate: "asc" },
      take: 100,
    });
    const rows = homework.map((h) => {
      const expected = h.section._count.students;
      return {
        title: h.title,
        class: `${h.section.class.name} ${h.section.name}`,
        subject: h.subject.name,
        dueDate: iso(h.dueDate),
        submitted: h.submissions.length,
        students: expected,
        submissionPercent: pct(h.submissions.length, expected),
        awaitingReview: h.submissions.filter((s) => !s.reviewedAt).length,
      };
    });
    if (sort === "lowest_submission") rows.sort((a, b) => (a.submissionPercent ?? 101) - (b.submissionPercent ?? 101));
    return {
      scope: ctx.session.role === "TEACHER" ? "homework you set" : "whole school",
      total: rows.length,
      truncated: rows.length > MAX_LIST,
      homework: rows.slice(0, MAX_LIST),
    };
  },
});

async function visiblePapers(ctx: Ctx, examWhere: Prisma.ExamWhereInput) {
  const scope = await markingScope(ctx.session, ctx.schoolId);
  if (!scope) return { papers: [], scoped: true };
  const yearId = await currentAcademicYearId(ctx.schoolId);
  const papers = await prisma.examSubject.findMany({
    where: {
      schoolId: ctx.schoolId,
      exam: { ...(yearId ? { academicYearId: yearId } : {}), ...(scope.all ? {} : { status: { not: "DRAFT" } }), ...examWhere },
    },
    include: { exam: true, class: true, subject: true, _count: { select: { marks: true } } },
    orderBy: [{ exam: { startDate: "desc" } }, { class: { order: "asc" } }, { examDate: "asc" }],
  });
  return { papers: papers.filter((p) => canMarkPaper(scope, p.classId, p.subjectId)), scoped: !scope.all };
}

const examsOverview = tool({
  name: "exams_overview",
  description:
    "This academic year's exams: status (draft, scheduled, ongoing, completed), dates, number of papers, and how far marks entry has got (papers fully marked, marks still missing). Teachers see only the papers they mark.",
  parameters: noParamsWithStatus(),
  schema: z.object({ status: z.enum(["DRAFT", "SCHEDULED", "ONGOING", "COMPLETED"]).optional() }),
  available: staffCan("exams.view"),
  async run(ctx, { status }) {
    const { papers, scoped } = await visiblePapers(ctx, status ? { status } : {});
    const enrolled = new Map(
      (await prisma.student.groupBy({ by: ["classId"], where: { schoolId: ctx.schoolId, status: "ACTIVE" }, _count: { _all: true } })).map((g) => [g.classId, g._count._all])
    );
    const exams = new Map<string, { name: string; status: string; from: string; to: string; papers: number; fullyMarked: number; marksMissing: number; upcomingPapers: { date: string | null; paper: string }[] }>();
    for (const p of papers) {
      const e = exams.get(p.examId) ?? { name: p.exam.name, status: p.exam.status.toLowerCase(), from: iso(p.exam.startDate), to: iso(p.exam.endDate), papers: 0, fullyMarked: 0, marksMissing: 0, upcomingPapers: [] };
      const missing = Math.max(0, (enrolled.get(p.classId) ?? 0) - p._count.marks);
      e.papers += 1;
      if (missing === 0) e.fullyMarked += 1;
      e.marksMissing += missing;
      if (p.examDate && p.examDate >= ctx.today && e.upcomingPapers.length < 8) e.upcomingPapers.push({ date: iso(p.examDate), paper: `${p.class.name} ${p.subject.name}` });
      exams.set(p.examId, e);
    }
    return { scope: scoped ? "papers you mark" : "whole school", exams: [...exams.values()] };
  },
});

function noParamsWithStatus() {
  return {
    type: "object",
    properties: { status: { type: "string", enum: ["DRAFT", "SCHEDULED", "ONGOING", "COMPLETED"], description: "Only exams in this state." } },
    additionalProperties: false,
  };
}

const examResults = tool({
  name: "exam_results",
  description:
    "Results analysis for an exam: per paper (class + subject) the average %, pass rate, highest and lowest; the top and bottom students; and students who failed a paper. Filter by exam name, class/section and subject. Defaults to the most recent exam with marks. Teachers see only papers they mark.",
  parameters: {
    type: "object",
    properties: {
      exam: { type: "string", description: "Exam name or part of it, e.g. 'half yearly'." },
      ...classParams,
      subject: { type: "string", description: "Subject name or part of it." },
    },
    additionalProperties: false,
  },
  schema: z.object({ exam: z.string().trim().max(60).optional(), ...classSchema, subject: z.string().trim().max(60).optional() }),
  available: staffCan("exams.view"),
  async run(ctx, { exam, subject, ...args }) {
    const filter = await resolveClassFilter(ctx, args);
    if (filter && "error" in filter) return filter;
    const { papers: all, scoped } = await visiblePapers(ctx, exam ? { name: { contains: exam, mode: "insensitive" } } : {});
    const marked = all.filter((p) => p._count.marks > 0);
    if (marked.length === 0) return { note: exam ? `No marks are entered for an exam matching "${exam}" that you can see.` : "No exam marks are entered yet that you can see." };
    const examId = marked[0].examId; // most recent first
    const papers = marked.filter(
      (p) => p.examId === examId && (!filter || p.classId === filter.classId) && (!subject || p.subject.name.toLowerCase().includes(subject.toLowerCase()))
    );
    if (papers.length === 0) return { note: "No marked papers match that class/subject for this exam." };

    const marks = await prisma.examMark.findMany({
      where: {
        schoolId: ctx.schoolId,
        examSubjectId: { in: papers.map((p) => p.id) },
        student: { status: "ACTIVE", ...(filter?.sectionId ? { sectionId: filter.sectionId } : {}) },
      },
      include: { student: { include: { class: true, section: true } } },
    });
    const paperById = new Map(papers.map((p) => [p.id, p]));
    const perPaper = new Map<string, number[]>();
    const absent = new Map<string, number>();
    const perStudent = new Map<string, { name: string; class: string; sum: number; n: number; failed: string[] }>();
    for (const m of marks) {
      const p = paperById.get(m.examSubjectId)!;
      if (m.isAbsent || m.isExempt || m.marksObtained === null) {
        if (m.isAbsent) absent.set(p.id, (absent.get(p.id) ?? 0) + 1);
        continue;
      }
      const score = (Number(m.marksObtained) / Number(p.maxMarks)) * 100;
      perPaper.set(p.id, [...(perPaper.get(p.id) ?? []), score]);
      const s = perStudent.get(m.studentId) ?? { name: fullName(m.student), class: classLabel(m.student), sum: 0, n: 0, failed: [] };
      s.sum += score;
      s.n += 1;
      if (Number(m.marksObtained) < Number(p.passingMarks)) s.failed.push(p.subject.name);
      perStudent.set(m.studentId, s);
    }
    const students = [...perStudent.values()].map((s) => ({ name: s.name, class: s.class, averagePercent: round1(s.sum / s.n), failedIn: s.failed }));
    students.sort((a, b) => b.averagePercent - a.averagePercent);
    const failing = students.filter((s) => s.failedIn.length > 0);
    return {
      exam: papers[0].exam.name,
      examStatus: papers[0].exam.status.toLowerCase(),
      scope: [filter?.label, scoped ? "papers you mark" : null].filter(Boolean).join(", ") || "whole school",
      papers: papers.map((p) => {
        const scores = perPaper.get(p.id) ?? [];
        const passPct = (Number(p.passingMarks) / Number(p.maxMarks)) * 100;
        return {
          paper: `${p.class.name} ${p.subject.name}`,
          maxMarks: Number(p.maxMarks),
          studentsMarked: scores.length,
          absent: absent.get(p.id) ?? 0,
          averagePercent: scores.length ? round1(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
          passPercent: pct(scores.filter((x) => x >= passPct).length, scores.length),
          highestPercent: scores.length ? round1(Math.max(...scores)) : null,
          lowestPercent: scores.length ? round1(Math.min(...scores)) : null,
        };
      }),
      topStudents: students.slice(0, 5),
      bottomStudents: students.slice(-5).reverse(),
      failedAPaper: failing.length,
      failingStudents: failing.slice(0, MAX_LIST),
    };
  },
});

const syllabusProgress = tool({
  name: "syllabus_progress",
  description:
    "How much of the syllabus has been completed, per class and subject (topics done of total, %), and which units are behind their target date. Teachers see the classes/subjects they teach; parents see their children's classes.",
  parameters: {
    type: "object",
    properties: { class: classParams.class, subject: { type: "string", description: "Subject name or part of it." } },
    additionalProperties: false,
  },
  schema: z.object({ class: classSchema.class, subject: z.string().trim().max(60).optional() }),
  available: anyoneCan("academics.view"),
  async run(ctx, { class: className, subject }) {
    const filter = await resolveClassFilter(ctx, { class: className });
    if (filter && "error" in filter) return filter;
    const yearId = await currentAcademicYearId(ctx.schoolId);
    const pairs = await teachingPairs(ctx);
    const familyClassIds = familyRole(ctx.session) ? [...new Set((await linkedStudents(ctx)).map((s) => s.classId))] : null;
    if ((pairs && pairs.length === 0) || (familyClassIds && familyClassIds.length === 0)) return { note: "No classes are linked to you." };

    const units = await prisma.syllabusUnit.findMany({
      where: {
        schoolId: ctx.schoolId,
        ...(yearId ? { academicYearId: yearId } : {}),
        ...(filter ? { classId: filter.classId } : {}),
        ...(familyClassIds ? { classId: { in: familyClassIds } } : {}),
        ...(pairs ? { OR: pairs } : {}),
        ...(subject ? { subject: { name: { contains: subject, mode: "insensitive" } } } : {}),
      },
      include: { class: true, subject: true, topics: { select: { isCompleted: true } } },
      orderBy: [{ class: { order: "asc" } }, { order: "asc" }],
    });
    const groups = new Map<string, { class: string; subject: string; done: number; total: number; behind: string[] }>();
    for (const u of units) {
      const key = `${u.classId}:${u.subjectId}`;
      const g = groups.get(key) ?? { class: u.class.name, subject: u.subject.name, done: 0, total: 0, behind: [] };
      const done = u.topics.filter((t) => t.isCompleted).length;
      g.done += done;
      g.total += u.topics.length;
      if (u.targetDate && u.targetDate < ctx.today && done < u.topics.length) g.behind.push(`${u.name} (target ${iso(u.targetDate)})`);
      groups.set(key, g);
    }
    const rows = [...groups.values()]
      .map((g) => ({ class: g.class, subject: g.subject, topicsDone: g.done, topicsTotal: g.total, percentComplete: pct(g.done, g.total), unitsBehindSchedule: g.behind }))
      .sort((a, b) => (a.percentComplete ?? 0) - (b.percentComplete ?? 0));
    return {
      note: rows.length === 0 ? "No syllabus has been set up for this." : undefined,
      total: rows.length,
      truncated: rows.length > MAX_LIST,
      progress: rows.slice(0, MAX_LIST),
    };
  },
});

const notices = tool({
  name: "notices",
  description: "Current notices and announcements the user can see (title, priority, dates, who it's for and the text). Optionally search by a word.",
  parameters: {
    type: "object",
    properties: { search: { type: "string", description: "Word or phrase to look for in the title or text." } },
    additionalProperties: false,
  },
  schema: z.object({ search: z.string().trim().max(60).optional() }),
  available: anyoneCan("notices.view"),
  async run(ctx, { search }) {
    const { session, schoolId } = ctx;
    // Same audience rules as the Notices page.
    let audience: Prisma.NoticeWhereInput = {};
    if (!roleCan(session, "notices.manage")) {
      const conditions: Prisma.NoticeAudienceWhereInput[] = [{ audienceType: "SCHOOL" }];
      if (session.role === "TEACHER") conditions.push({ audienceType: "TEACHERS" });
      if (STAFF_ROLES.includes(session.role)) conditions.push({ audienceType: "STAFF" });
      if (session.role === "PARENT") conditions.push({ audienceType: "PARENTS" });
      if (session.role === "STUDENT") conditions.push({ audienceType: "STUDENTS" });
      if (familyRole(session)) {
        const classIds = [...new Set((await linkedStudents(ctx)).map((s) => s.classId))];
        if (classIds.length > 0) conditions.push({ audienceType: "CLASS", classId: { in: classIds } });
      }
      audience = { audiences: { some: { OR: conditions } } };
    }
    const rows = await prisma.notice.findMany({
      where: {
        schoolId,
        publishDate: { lte: ctx.today },
        OR: [{ expiryDate: null }, { expiryDate: { gte: ctx.today } }],
        ...audience,
        ...(search ? { AND: [{ OR: [{ title: { contains: search, mode: "insensitive" } }, { description: { contains: search, mode: "insensitive" } }] }] } : {}),
      },
      include: { audiences: { include: { class: { select: { name: true } } } } },
      orderBy: [{ publishDate: "desc" }],
      take: 15,
    });
    return {
      count: rows.length,
      notices: rows.map((n) => ({
        title: n.title,
        priority: n.priority.toLowerCase(),
        published: iso(n.publishDate),
        expires: n.expiryDate ? iso(n.expiryDate) : null,
        for: n.audiences.map((a) => (a.audienceType === "CLASS" ? (a.class?.name ?? "a class") : a.audienceType.toLowerCase())),
        text: n.description.slice(0, 500),
      })),
    };
  },
});

export const ACADEMIC_TOOLS = [attendanceReport, timetable, homeworkOverview, examsOverview, examResults, syllabusProgress, notices] as const;
