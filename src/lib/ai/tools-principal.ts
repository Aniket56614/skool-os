import "server-only";

import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { roleCan } from "@/lib/rbac";
import type { SessionPayload } from "@/lib/auth/session";
import { APPROVAL_KIND_LABELS, loadApprovals } from "@/lib/school-approvals";
import { KIND_LABELS, loadCalendar } from "@/lib/calendar";
import { conductScope } from "@/lib/conduct-access";
import { ALL_CATEGORY_LABELS, SEVERITY_LABELS } from "@/lib/conduct";
import { OBSERVATION_CRITERIA, RATING_LABELS, parseRatings } from "@/lib/observations";
import { sessionIncludes } from "@/lib/ptm";
import { coverDay } from "@/lib/substitutions";
import { teachingAssignments } from "@/lib/teaching-assignments.server";
import { CERTIFICATE_LABELS } from "@/lib/certificates";
import { addDays, schoolToday, weekStartOf } from "@/lib/school-day";
import { MAX_LIST, tool, anyoneCan, staffCan, noParams, classParams, classSchema, dateSchema, parseDate, iso, fullName, classLabel, resolveClassFilter, nameWhere } from "./toolkit";

// ---------------------------------------------------------------------------
// Approvals, calendar, PTMs, conduct, lesson plans, observations, cover and
// year-end promotion. Every tool scopes itself from the session through the
// same helpers the module pages use, so the assistant can never show more
// than the page would (e.g. confidential conduct notes stay with leadership).
// ---------------------------------------------------------------------------

/** "Class 5 A" for a Section row (classLabel is for a student, which has both). */
const sectionLabel = (s: { name: string; class: { name: string } }) => `${s.class.name} ${s.name}`;
const any = (...checks: ((s: SessionPayload) => boolean)[]) => (s: SessionPayload) => checks.some((c) => c(s));
const day = (d: string | undefined) => (d ? parseDate(d) : schoolToday());

const pendingApprovals = tool({
  name: "pending_approvals",
  description:
    "Everything waiting for the user's decision across modules (staff and student leave, fee refunds, fee concession and certificate requests, admission applications, lesson plans, approval tasks): counts by type and the oldest items first. Use for 'what's waiting for me', 'what do I need to approve'.",
  parameters: noParams,
  schema: z.object({}),
  available: staffCan("approvals.view"),
  async run(ctx) {
    const items = await loadApprovals(ctx.session);
    const byKind = new Map<string, number>();
    for (const i of items) byKind.set(i.kind, (byKind.get(i.kind) ?? 0) + 1);
    const now = Date.now();
    return {
      total: items.length,
      byType: [...byKind.entries()].map(([k, n]) => ({ type: APPROVAL_KIND_LABELS[k as keyof typeof APPROVAL_KIND_LABELS], count: n })),
      waitingOverTwoDays: items.filter((i) => now - Date.parse(i.createdAt) > 2 * 86_400_000).length,
      oldest: items.slice(0, MAX_LIST).map((i) => ({ type: APPROVAL_KIND_LABELS[i.kind], title: i.title, about: i.subtitle, detail: i.meta ?? i.detail, since: i.createdAt.slice(0, 10) })),
      openAt: "/approvals",
    };
  },
});

const schoolCalendar = tool({
  name: "school_calendar",
  description:
    "What's on the school calendar in a date range (default: today to 30 days ahead): events, holidays, exams, parent-teacher meetings and fee due dates, limited to what this user is invited to. Use for 'what's happening this week', 'when is sports day', 'is Monday a holiday'.",
  parameters: {
    type: "object",
    properties: {
      from: { type: "string", description: "YYYY-MM-DD. Default today." },
      to: { type: "string", description: "YYYY-MM-DD. Default 30 days after 'from'." },
      search: { type: "string", description: "Only items whose title contains this, e.g. 'sports'." },
    },
    additionalProperties: false,
  },
  schema: z.object({ from: dateSchema.optional(), to: dateSchema.optional(), search: z.string().trim().max(60).optional() }),
  available: anyoneCan("calendar.view"),
  async run(ctx, { from, to, search }) {
    const start = day(from);
    const end = to ? parseDate(to) : addDays(start, 30);
    if (end < start) return { error: "'to' is before 'from'." };
    if (end.getTime() - start.getTime() > 400 * 86_400_000) return { error: "Ask for a range of a year or less." };
    let items = await loadCalendar(ctx.session, start, end);
    if (search) items = items.filter((i) => i.title.toLowerCase().includes(search.toLowerCase()));
    return {
      from: iso(start),
      to: iso(end),
      count: items.length,
      items: items.slice(0, 40).map((i) => ({ type: KIND_LABELS[i.kind], title: i.title, label: i.label, start: i.start, end: i.end, time: i.startTime ? `${i.startTime}${i.endTime ? `–${i.endTime}` : ""}` : null, location: i.location ?? null })),
    };
  },
});

const ptmStatus = tool({
  name: "ptm_status",
  description:
    "Parent-teacher meetings: the next (or a named) meeting with how many families booked and came per class, and who hasn't booked. Teachers get their own schedule; parents get their children's booked time and the teacher's notes. Use for 'who hasn't booked the PTM', 'when is my PTM', 'how many parents came'.",
  parameters: {
    type: "object",
    properties: { meeting: { type: "string", description: "Part of the meeting's name, e.g. 'Term 1'. Omit for the next one (or the latest past one)." } },
    additionalProperties: false,
  },
  schema: z.object({ meeting: z.string().trim().max(80).optional() }),
  available: any(anyoneCan("ptm.manage"), anyoneCan("ptm.conduct"), anyoneCan("ptm.book")),
  async run(ctx, { meeting }) {
    const today = schoolToday();
    const sessions = await prisma.ptmSession.findMany({
      where: { schoolId: ctx.schoolId, ...(meeting ? { title: { contains: meeting, mode: "insensitive" } } : {}) },
      orderBy: { date: "asc" },
      include: { bookings: { include: { student: { select: { firstName: true, lastName: true, sectionId: true } }, staff: { select: { firstName: true, lastName: true } } } } },
    });
    const row = sessions.find((s) => s.date >= today) ?? sessions[sessions.length - 1];
    if (!row) return { message: "No parent-teacher meetings have been scheduled." };
    const base = { meeting: row.title, date: iso(row.date), time: `${row.startTime}–${row.endTime}`, minutesPerFamily: row.slotMinutes, bookingOpen: row.bookingOpen, past: row.date < today };

    if (ctx.session.role === "PARENT") {
      const kids = await prisma.student.findMany({ where: { schoolId: ctx.schoolId, status: "ACTIVE", guardians: { some: { guardian: { userId: ctx.session.userId } } } }, include: { section: { include: { classTeacher: true } } } });
      return {
        ...base,
        children: kids
          .filter((k) => sessionIncludes(row, k.sectionId))
          .map((k) => {
            const b = row.bookings.find((x) => x.studentId === k.id);
            return { child: fullName(k), teacher: k.section.classTeacher ? fullName(k.section.classTeacher) : null, booked: b?.slotTime ?? null, status: b?.status.toLowerCase() ?? "not booked", teacherNotes: b?.teacherNote ?? null };
          }),
        bookAt: `/ptm/${row.id}`,
      };
    }

    const isManager = roleCan(ctx.session, "ptm.manage");
    const sections = await prisma.section.findMany({
      where: { schoolId: ctx.schoolId, ...(row.sectionIds.length ? { id: { in: row.sectionIds } } : {}), ...(isManager ? {} : { classTeacherId: ctx.session.staffId ?? "none" }) },
      include: { class: true, classTeacher: true, students: { where: { status: "ACTIVE" }, select: { id: true, firstName: true, lastName: true } } },
      orderBy: [{ class: { order: "asc" } }, { name: "asc" }],
    });
    const booked = new Set(row.bookings.map((b) => b.studentId));
    const mine = isManager ? row.bookings : row.bookings.filter((b) => b.staffId === ctx.session.staffId);
    return {
      ...base,
      classes: sections.map((s) => {
        const ids = new Set(s.students.map((st) => st.id));
        const bs = row.bookings.filter((b) => ids.has(b.studentId));
        return {
          class: sectionLabel(s),
          classTeacher: s.classTeacher ? fullName(s.classTeacher) : "none",
          students: s.students.length,
          booked: bs.length,
          came: bs.filter((b) => b.status === "ATTENDED").length,
          didNotCome: bs.filter((b) => b.status === "NO_SHOW").length,
          notBooked: s.students.filter((st) => !booked.has(st.id)).slice(0, 15).map(fullName),
        };
      }),
      ...(isManager ? {} : { mySchedule: mine.sort((a, b) => a.slotTime.localeCompare(b.slotTime)).map((b) => ({ time: b.slotTime, student: fullName(b.student), status: b.status.toLowerCase(), familyWantsToDiscuss: b.parentNote })) }),
    };
  },
});

const conductLog = tool({
  name: "conduct_log",
  description:
    "The conduct & wellbeing log: concerns and merits per student, with a points total. Filter by student name, class, type (concern/merit), open only, or the last N days. Use for 'which students have repeated behaviour issues', 'Riya's conduct record', 'merits this month'. Parents only see what the school shared with them.",
  parameters: {
    type: "object",
    properties: {
      student: { type: "string", description: "Student's name." },
      ...classParams,
      type: { type: "string", enum: ["concern", "merit"] },
      openOnly: { type: "boolean", description: "Only concerns not yet resolved." },
      days: { type: "number", description: "Only the last N days. Default 90." },
    },
    additionalProperties: false,
  },
  schema: z.object({ student: z.string().trim().max(80).optional(), ...classSchema, type: z.enum(["concern", "merit"]).optional(), openOnly: z.boolean().optional(), days: z.number().int().min(1).max(400).optional() }),
  available: any(anyoneCan("conduct.record"), anyoneCan("conduct.manage"), anyoneCan("conduct.viewOwn")),
  async run(ctx, args) {
    const scope = await conductScope(ctx.session);
    if (!scope) return { error: "Not available for your role." };
    const cls = await resolveClassFilter(ctx, args);
    if (cls && "error" in cls) return cls;
    const where: Prisma.ConductRecordWhereInput = {
      AND: [
        scope.where,
        { occurredOn: { gte: addDays(schoolToday(), -(args.days ?? 90)) } },
        args.type ? { kind: args.type === "merit" ? "MERIT" : "CONCERN" } : {},
        args.openOnly ? { status: "OPEN", kind: "CONCERN" } : {},
        args.student ? { student: nameWhere(args.student) } : {},
        cls ? { student: cls.sectionId ? { sectionId: cls.sectionId } : { classId: cls.classId } } : {},
      ],
    };
    const records = await prisma.conductRecord.findMany({ where, include: { student: { include: { class: true, section: true } } }, orderBy: { occurredOn: "desc" }, take: 200 });
    const family = ctx.session.role === "PARENT";
    const byStudent = new Map<string, { student: string; class: string; concerns: number; merits: number; points: number; open: number }>();
    for (const r of records) {
      const e = byStudent.get(r.studentId) ?? { student: fullName(r.student), class: classLabel(r.student), concerns: 0, merits: 0, points: 0, open: 0 };
      if (r.kind === "MERIT") e.merits++;
      else e.concerns++;
      if (r.kind === "CONCERN" && r.status === "OPEN") e.open++;
      e.points += r.points;
      byStudent.set(r.studentId, e);
    }
    return {
      period: `last ${args.days ?? 90} days`,
      entries: records.length,
      students: [...byStudent.values()].sort((a, b) => b.concerns - a.concerns || a.points - b.points).slice(0, MAX_LIST),
      recent: records.slice(0, MAX_LIST).map((r) => ({
        date: iso(r.occurredOn),
        student: fullName(r.student),
        type: r.kind.toLowerCase(),
        category: ALL_CATEGORY_LABELS[r.category] ?? r.category,
        ...(r.kind === "CONCERN" ? { severity: SEVERITY_LABELS[r.severity], status: r.status.toLowerCase() } : {}),
        summary: r.title,
        ...(family ? {} : { reportedBy: r.reportedByName, actionTaken: r.actionTaken, confidential: r.confidential }),
      })),
    };
  },
});

const lessonPlanStatus = tool({
  name: "lesson_plan_status",
  description:
    "Lesson plans for a week (default this week). Reviewers get each teacher's submitted/approved count against the classes they teach and what's waiting for review; teachers get their own plans and which classes are still unplanned. Use for 'which teachers haven't submitted lesson plans', 'have I planned next week'.",
  parameters: { type: "object", properties: { week: { type: "string", description: "Any date in the week, YYYY-MM-DD. Default today." } }, additionalProperties: false },
  schema: z.object({ week: dateSchema.optional() }),
  available: any(staffCan("lessonPlans.review"), staffCan("lessonPlans.write")),
  async run(ctx, { week }) {
    const weekStart = weekStartOf(day(week));
    if (roleCan(ctx.session, "lessonPlans.review")) {
      const year = await prisma.academicYear.findFirst({ where: { schoolId: ctx.schoolId, isActive: true }, select: { id: true } });
      const [pairs, plans] = await Promise.all([
        prisma.timetableSlot.findMany({ where: { schoolId: ctx.schoolId, ...(year ? { academicYearId: year.id } : {}) }, select: { staffId: true, sectionId: true, subjectId: true, staff: { select: { firstName: true, lastName: true } } }, distinct: ["staffId", "sectionId", "subjectId"] }),
        prisma.lessonPlan.findMany({ where: { schoolId: ctx.schoolId, weekStart }, select: { staffId: true, status: true } }),
      ]);
      const teachers = new Map<string, { teacher: string; classes: number; submitted: number; approved: number; changesRequested: number }>();
      for (const p of pairs) {
        const t = teachers.get(p.staffId) ?? { teacher: fullName(p.staff), classes: 0, submitted: 0, approved: 0, changesRequested: 0 };
        t.classes++;
        teachers.set(p.staffId, t);
      }
      for (const p of plans) {
        const t = teachers.get(p.staffId);
        if (!t) continue;
        if (p.status !== "DRAFT") t.submitted++;
        if (p.status === "APPROVED") t.approved++;
        if (p.status === "CHANGES_REQUESTED") t.changesRequested++;
      }
      const rows = [...teachers.values()].map((t) => ({ ...t, submitted: Math.min(t.submitted, t.classes) }));
      return {
        weekOf: iso(weekStart),
        waitingForReview: plans.filter((p) => p.status === "SUBMITTED").length,
        teachersFullyPlanned: rows.filter((r) => r.submitted >= r.classes).length,
        teachersNotStarted: rows.filter((r) => r.submitted === 0).map((r) => r.teacher).slice(0, 30),
        teachers: rows.sort((a, b) => a.submitted / a.classes - b.submitted / b.classes).slice(0, 40),
      };
    }
    if (!ctx.session.staffId) return { error: "Your login isn't linked to a staff profile." };
    const a = await teachingAssignments(ctx.schoolId, ctx.session.staffId);
    const [sections, subjects, plans] = await Promise.all([
      prisma.section.findMany({ where: { id: { in: a.pairs.map(([s]) => s) } }, include: { class: true } }),
      prisma.subject.findMany({ where: { id: { in: a.pairs.map(([, s]) => s) } } }),
      prisma.lessonPlan.findMany({ where: { schoolId: ctx.schoolId, staffId: ctx.session.staffId, weekStart } }),
    ]);
    return {
      weekOf: iso(weekStart),
      classes: a.pairs.map(([sec, sub]) => {
        const s = sections.find((x) => x.id === sec);
        const p = plans.find((x) => x.sectionId === sec && x.subjectId === sub);
        return { class: s ? sectionLabel(s) : sec, subject: subjects.find((x) => x.id === sub)?.name ?? sub, plan: p ? p.status.toLowerCase().replace("_", " ") : "not planned", reviewerNote: p?.reviewComment ?? null };
      }),
    };
  },
});

const observationSummary = tool({
  name: "observation_summary",
  description:
    "Classroom observations: recent visits with ratings, the average rating per area across the school, and teachers not observed in 60 days. Teachers get the feedback shared with them. Use for 'which teachers need support', 'who is due for an observation', 'my last observation'.",
  parameters: { type: "object", properties: { teacher: { type: "string", description: "Teacher's name, to see just their observations." } }, additionalProperties: false },
  schema: z.object({ teacher: z.string().trim().max(80).optional() }),
  available: any(staffCan("observations.manage"), staffCan("observations.viewOwn")),
  async run(ctx, { teacher }) {
    const manage = roleCan(ctx.session, "observations.manage");
    const where: Prisma.ClassObservationWhereInput = manage
      ? { schoolId: ctx.schoolId, ...(teacher ? { staff: nameWhere(teacher) } : {}) }
      : { schoolId: ctx.schoolId, staffId: ctx.session.staffId ?? "none", sharedAt: { not: null } };
    const obs = await prisma.classObservation.findMany({ where, include: { staff: { select: { id: true, firstName: true, lastName: true } } }, orderBy: { observedOn: "desc" }, take: 100 });
    const sums: Record<string, { total: number; n: number }> = {};
    for (const o of obs) {
      const r = parseRatings(o.ratings);
      for (const c of OBSERVATION_CRITERIA) {
        const v = r[c.key];
        if (!v) continue;
        const acc = (sums[c.key] ??= { total: 0, n: 0 });
        acc.total += v;
        acc.n++;
      }
    }
    let dueForVisit: string[] | undefined;
    if (manage && !teacher) {
      const [staff, last] = await Promise.all([
        prisma.staff.findMany({ where: { schoolId: ctx.schoolId, employmentStatus: "ACTIVE", user: { role: "TEACHER" } }, select: { id: true, firstName: true, lastName: true } }),
        prisma.classObservation.groupBy({ by: ["staffId"], where: { schoolId: ctx.schoolId }, _max: { observedOn: true } }),
      ]);
      const cutoff = addDays(schoolToday(), -60);
      const lastBy = new Map(last.map((l) => [l.staffId, l._max.observedOn]));
      dueForVisit = staff.filter((s) => !lastBy.get(s.id) || lastBy.get(s.id)! < cutoff).map(fullName).slice(0, 30);
    }
    return {
      observations: obs.length,
      averageByArea: OBSERVATION_CRITERIA.map((c) => ({ area: c.label, average: sums[c.key] ? Math.round((sums[c.key].total / sums[c.key].n) * 10) / 10 : null })),
      scale: "1 Needs support · 2 Developing · 3 Good · 4 Outstanding",
      recent: obs.slice(0, MAX_LIST).map((o) => ({ date: iso(o.observedOn), teacher: fullName(o.staff), class: o.classLabel, subject: o.subjectName, overall: RATING_LABELS[o.overall] ?? null, strengths: o.strengths, nextSteps: o.improvements, teacherResponded: !!o.acknowledgedAt })),
      ...(dueForVisit ? { dueForVisit } : {}),
    };
  },
});

const coverArrangements = tool({
  name: "cover_arrangements",
  description:
    "Substitutions for a day (default today): which teachers are away, every period of theirs, who is covering it and which periods still have no cover, plus who has taken the most covers in the last 30 days. Teachers get their own cover periods. Use for 'who is covering today', 'which periods are uncovered', 'am I covering anything tomorrow'.",
  parameters: { type: "object", properties: { date: { type: "string", description: "YYYY-MM-DD. Default today." } }, additionalProperties: false },
  schema: z.object({ date: dateSchema.optional() }),
  available: any(staffCan("timetable.manage"), staffCan("timetable.view")),
  async run(ctx, { date }) {
    const d = day(date);
    if (!roleCan(ctx.session, "timetable.manage")) {
      const mine = await prisma.substitution.findMany({
        where: { schoolId: ctx.schoolId, date: d, substituteStaffId: ctx.session.staffId ?? "none" },
        include: { slot: { include: { period: true, subject: true, section: { include: { class: true } } } }, absentStaff: { select: { firstName: true, lastName: true } } },
      });
      return { date: iso(d), myCoverPeriods: mine.sort((a, b) => a.slot.period.order - b.slot.period.order).map((m) => ({ period: m.slot.period.name, time: m.slot.period.startTime, class: sectionLabel(m.slot.section), subject: m.slot.subject.name, coveringFor: fullName(m.absentStaff) })) };
    }
    const [cover, load] = await Promise.all([
      coverDay(ctx.schoolId, d),
      prisma.substitution.groupBy({ by: ["substituteStaffId"], where: { schoolId: ctx.schoolId, date: { gte: addDays(d, -30), lte: d } }, _count: { _all: true }, orderBy: { _count: { substituteStaffId: "desc" } }, take: 10 }),
    ]);
    const names = await prisma.staff.findMany({ where: { id: { in: load.map((l) => l.substituteStaffId) } }, select: { id: true, firstName: true, lastName: true } });
    return {
      date: iso(d),
      away: cover.absent,
      periods: cover.slots.length,
      covered: cover.slots.filter((s) => s.substitution).length,
      uncovered: cover.slots.filter((s) => !s.substitution).map((s) => ({ period: s.periodName, class: s.classLabel, subject: s.subjectName, teacherAway: s.absentName, bestFreeTeacher: s.candidates[0]?.name ?? "nobody free" })),
      coveredBy: cover.slots.filter((s) => s.substitution).map((s) => ({ period: s.periodName, class: s.classLabel, by: s.substitution!.name, for: s.absentName })),
      mostCoversLast30Days: load.map((l) => ({ teacher: (() => { const n = names.find((x) => x.id === l.substituteStaffId); return n ? fullName(n) : "?"; })(), covers: l._count._all })),
      arrangeAt: `/timetable/substitutions?date=${iso(d)}`,
    };
  },
});

const promotionProgress = tool({
  name: "promotion_progress",
  description: "Year-end rollover progress: for the next academic year, how many students have been promoted, detained, graduated or left, and how many are still to move, by class. Use for 'how far is the promotion', 'which classes haven't been promoted yet'.",
  parameters: noParams,
  schema: z.object({}),
  available: staffCan("promotions.manage"),
  async run(ctx) {
    const years = await prisma.academicYear.findMany({ where: { schoolId: ctx.schoolId }, orderBy: { startDate: "asc" } });
    const current = years.find((y) => y.isActive) ?? years[years.length - 1];
    const next = current ? years.find((y) => y.startDate > current.startDate) : undefined;
    if (!current || !next) return { message: `There's no academic year after ${current?.name ?? "the current one"} yet. Create it in School Setup first.` };
    const [byOutcome, remaining] = await Promise.all([
      prisma.studentPromotion.groupBy({ by: ["outcome"], where: { schoolId: ctx.schoolId, toYearId: next.id }, _count: { _all: true } }),
      prisma.student.findMany({ where: { schoolId: ctx.schoolId, status: "ACTIVE", promotions: { none: { toYearId: next.id } } }, select: { class: { select: { name: true, order: true } } } }),
    ]);
    const left = new Map<string, { order: number; n: number }>();
    for (const r of remaining) left.set(r.class.name, { order: r.class.order, n: (left.get(r.class.name)?.n ?? 0) + 1 });
    return {
      from: current.name,
      to: next.name,
      newYearIsCurrent: next.isActive,
      moved: Object.fromEntries(byOutcome.map((o) => [o.outcome.toLowerCase(), o._count._all])),
      stillToMove: remaining.length,
      stillToMoveByClass: [...left.entries()].sort((a, b) => a[1].order - b[1].order).map(([cls, v]) => ({ class: cls, students: v.n })),
      openAt: "/promotions",
    };
  },
});

const myRequests = tool({
  name: "my_requests",
  description: "The parent's certificate and fee concession requests to the school office, with their status and the school's reply. Use for 'is my bonafide certificate ready', 'what happened to my concession request'.",
  parameters: noParams,
  schema: z.object({}),
  available: anyoneCan("requests.raise"),
  async run(ctx) {
    const [certs, concessions] = await Promise.all([
      prisma.certificateRequest.findMany({ where: { schoolId: ctx.schoolId, requestedById: ctx.session.userId }, include: { student: true }, orderBy: { createdAt: "desc" }, take: 20 }),
      prisma.concessionRequest.findMany({ where: { schoolId: ctx.schoolId, requestedById: ctx.session.userId }, include: { student: true, concession: true }, orderBy: { createdAt: "desc" }, take: 20 }),
    ]);
    return {
      certificates: certs.map((c) => ({ child: fullName(c.student), certificate: CERTIFICATE_LABELS[c.type], purpose: c.purpose, status: c.status.toLowerCase(), asked: iso(c.createdAt), schoolReply: c.reviewComment })),
      concessions: concessions.map((c) => ({ child: fullName(c.student), concession: c.concession.name, status: c.status.toLowerCase(), asked: iso(c.createdAt), schoolReply: c.reviewComment })),
      raiseNewAt: "/requests",
    };
  },
});

export const PRINCIPAL_TOOLS = [pendingApprovals, schoolCalendar, ptmStatus, conductLog, lessonPlanStatus, observationSummary, coverArrangements, promotionProgress, myRequests] as const;
