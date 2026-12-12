import "server-only";

import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { outstandingAmount } from "@/lib/fees";
import { roleCan, ROLE_LABELS } from "@/lib/rbac";
import type { SessionPayload } from "@/lib/auth/session";
import {
  MAX_LIST,
  type Ctx,
  tool,
  staffCan,
  familyRole,
  noParams,
  daysBefore,
  iso,
  round1,
  pct,
  fullName,
  attendanceSectionScope,
  teachingPairs,
  currentAcademicYearId,
  linkedStudents,
  markPct,
} from "./toolkit";
import { PEOPLE_TOOLS } from "./tools-people";
import { ACADEMIC_TOOLS } from "./tools-academics";
import { FAMILY_TOOLS } from "./tools-family";
import { OPERATIONS_TOOLS } from "./tools-operations";
import { PRINCIPAL_TOOLS } from "./tools-principal";

/**
 * SECURITY MODEL
 * The model never touches the database. It can only call the tools below (and
 * the module tools in ./tools-*.ts), and
 * every tool derives its scope (school, class sections, linked children, own
 * tasks) from the signed-in user's session — never from arguments the model
 * supplies. Tools are also filtered per role before the model sees them, and
 * re-checked inside `execute`, so a hallucinated or injected call to a tool the
 * user may not use is refused server-side.
 */

const RESOLVED_TASK_STATUSES = ["APPROVED", "REJECTED", "DONE"] as const;

// ---------------------------------------------------------------------------
// Staff tools
// ---------------------------------------------------------------------------

const attendanceToday = tool({
  name: "attendance_today",
  description:
    "Today's student attendance: how many were marked, present, absent, late, and each absent student's name with their class and section. Use this for any 'today's summary' question.",
  parameters: noParams,
  schema: z.object({}),
  available: staffCan("attendance.student.view"),
  async run(ctx) {
    const scope = await attendanceSectionScope(ctx);
    const where: Prisma.StudentAttendanceWhereInput = { schoolId: ctx.schoolId, date: ctx.today, ...scope };
    const [grouped, absent] = await Promise.all([
      prisma.studentAttendance.groupBy({ by: ["status"], where, _count: true }),
      prisma.studentAttendance.findMany({
        where: { ...where, status: "ABSENT" },
        include: { student: { include: { class: true, section: true } } },
        orderBy: [
          { student: { class: { order: "asc" } } },
          { student: { section: { name: "asc" } } },
          { student: { firstName: "asc" } },
        ],
        take: MAX_LIST,
      }),
    ]);
    const count = (s: string) => grouped.find((g) => g.status === s)?._count ?? 0;
    const marked = grouped.reduce((sum, g) => sum + g._count, 0);
    return {
      date: iso(ctx.today),
      scope: ctx.session.role === "TEACHER" ? "your class-teacher sections" : "whole school",
      marked,
      present: count("PRESENT"),
      absent: count("ABSENT"),
      late: count("LATE"),
      note: marked === 0 ? "No attendance has been marked yet today for this scope." : undefined,
      absentStudents: absent.map((a) => ({
        name: fullName(a.student),
        class: a.student.class.name,
        section: a.student.section.name,
      })),
      absentListTruncated: count("ABSENT") > MAX_LIST,
    };
  },
});

const lowestAttendanceClasses = tool({
  name: "lowest_attendance_classes",
  description: "Rank class sections by attendance percentage over the last N days, lowest first.",
  parameters: {
    type: "object",
    properties: {
      days: { type: "integer", description: "Look-back window in days (1-90). Default 30." },
      limit: { type: "integer", description: "Number of sections to return (1-15). Default 5." },
    },
    additionalProperties: false,
  },
  schema: z.object({ days: z.number().int().min(1).max(90).default(30), limit: z.number().int().min(1).max(15).default(5) }),
  available: staffCan("attendance.student.view"),
  async run(ctx, { days, limit }) {
    const scope = await attendanceSectionScope(ctx);
    const grouped = await prisma.studentAttendance.groupBy({
      by: ["sectionId", "status"],
      where: { schoolId: ctx.schoolId, date: { gte: daysBefore(ctx.today, days - 1), lte: ctx.today }, ...scope },
      _count: true,
    });
    const bySection = new Map<string, { present: number; marked: number }>();
    for (const g of grouped) {
      const e = bySection.get(g.sectionId) ?? { present: 0, marked: 0 };
      e.marked += g._count;
      if (g.status === "PRESENT") e.present += g._count;
      bySection.set(g.sectionId, e);
    }
    const sections = await prisma.section.findMany({ where: { id: { in: [...bySection.keys()] } }, include: { class: true } });
    const rows = sections
      .map((s) => {
        const e = bySection.get(s.id)!;
        return { class: `${s.class.name} ${s.name}`, attendancePercent: pct(e.present, e.marked), daysMarked: e.marked };
      })
      .sort((a, b) => (a.attendancePercent ?? 101) - (b.attendancePercent ?? 101))
      .slice(0, limit);
    return { windowDays: days, sections: rows };
  },
});

const studentsBelowAttendance = tool({
  name: "students_below_attendance",
  description: "List students whose attendance over the last N days is below a percentage threshold.",
  parameters: {
    type: "object",
    properties: {
      threshold_percent: { type: "number", description: "Attendance percentage threshold (1-100). Default 75." },
      days: { type: "integer", description: "Look-back window in days (1-180). Default 30." },
    },
    additionalProperties: false,
  },
  schema: z.object({ threshold_percent: z.number().min(1).max(100).default(75), days: z.number().int().min(1).max(180).default(30) }),
  available: staffCan("attendance.student.view"),
  async run(ctx, { threshold_percent, days }) {
    const scope = await attendanceSectionScope(ctx);
    const grouped = await prisma.studentAttendance.groupBy({
      by: ["studentId", "status"],
      where: { schoolId: ctx.schoolId, date: { gte: daysBefore(ctx.today, days - 1), lte: ctx.today }, ...scope },
      _count: true,
    });
    const byStudent = new Map<string, { present: number; marked: number }>();
    for (const g of grouped) {
      const e = byStudent.get(g.studentId) ?? { present: 0, marked: 0 };
      e.marked += g._count;
      if (g.status === "PRESENT") e.present += g._count;
      byStudent.set(g.studentId, e);
    }
    const flagged = [...byStudent.entries()]
      .filter(([, e]) => e.marked >= 3 && (e.present / e.marked) * 100 < threshold_percent)
      .map(([studentId, e]) => ({ studentId, pct: pct(e.present, e.marked) ?? 0, marked: e.marked }))
      .sort((a, b) => a.pct - b.pct);
    const students = await prisma.student.findMany({
      where: { schoolId: ctx.schoolId, status: "ACTIVE", id: { in: flagged.slice(0, MAX_LIST * 2).map((f) => f.studentId) } },
      include: { class: true, section: true },
    });
    const byId = new Map(students.map((s) => [s.id, s]));
    const rows = flagged
      .filter((f) => byId.has(f.studentId))
      .slice(0, MAX_LIST)
      .map((f) => {
        const s = byId.get(f.studentId)!;
        return { name: fullName(s), class: `${s.class.name} ${s.section.name}`, attendancePercent: f.pct, daysMarked: f.marked };
      });
    return { thresholdPercent: threshold_percent, windowDays: days, totalFlagged: flagged.length, students: rows };
  },
});

const teachersOnLeave = tool({
  name: "teachers_on_leave",
  description: "Staff members with approved leave on a given date (default today).",
  parameters: {
    type: "object",
    properties: { date: { type: "string", description: "YYYY-MM-DD. Defaults to today." } },
    additionalProperties: false,
  },
  schema: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }),
  available: staffCan("leave.approve"),
  async run(ctx, { date }) {
    const day = date ? new Date(`${date}T00:00:00.000Z`) : ctx.today;
    const leaves = await prisma.leaveRequest.findMany({
      where: { schoolId: ctx.schoolId, status: "APPROVED", startDate: { lte: day }, endDate: { gte: day } },
      include: { staff: true, leaveType: true },
      take: MAX_LIST * 2,
    });
    return {
      date: iso(day),
      onLeave: leaves.map((l) => ({
        name: fullName(l.staff),
        designation: l.staff.designation,
        leaveType: l.leaveType.name,
        from: iso(l.startDate),
        to: iso(l.endDate),
      })),
    };
  },
});

const feeOutstandingSummary = tool({
  name: "fee_outstanding_summary",
  description: "School-wide outstanding and overdue fee totals, with the classes owing the most.",
  parameters: noParams,
  schema: z.object({}),
  available: staffCan("fees.view"),
  async run(ctx) {
    const items = await prisma.studentFeeItem.findMany({
      where: { schoolId: ctx.schoolId, status: { in: ["PENDING", "PARTIAL", "OVERDUE"] } },
      select: {
        studentId: true,
        dueDate: true,
        amount: true,
        concessionAmount: true,
        lateFeeAmount: true,
        paidAmount: true,
        student: { select: { class: { select: { name: true } } } },
      },
    });
    let total = 0;
    let overdue = 0;
    const students = new Set<string>();
    const overdueStudents = new Set<string>();
    const byClass = new Map<string, number>();
    for (const i of items) {
      const balance = outstandingAmount(i);
      if (balance <= 0) continue;
      total += balance;
      students.add(i.studentId);
      byClass.set(i.student.class.name, (byClass.get(i.student.class.name) ?? 0) + balance);
      if (i.dueDate < ctx.today) {
        overdue += balance;
        overdueStudents.add(i.studentId);
      }
    }
    return {
      currency: "INR",
      totalOutstanding: Math.round(total),
      overdueAmount: Math.round(overdue),
      studentsWithBalance: students.size,
      studentsWithOverdue: overdueStudents.size,
      topClasses: [...byClass.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([className, amount]) => ({ class: className, outstanding: Math.round(amount) })),
    };
  },
});

const listTasks = tool({
  name: "list_tasks",
  description:
    "List open tasks. Users who manage tasks see the whole school's tasks; everyone else only sees tasks assigned to themselves.",
  parameters: {
    type: "object",
    properties: {
      overdue_only: { type: "boolean", description: "Only tasks past their due date." },
      mine_only: { type: "boolean", description: "Only tasks assigned to the current user." },
    },
    additionalProperties: false,
  },
  schema: z.object({ overdue_only: z.boolean().default(false), mine_only: z.boolean().default(false) }),
  available: (s) => !!s.schoolId && roleCan(s, "tasks.viewOwn"),
  async run(ctx, { overdue_only, mine_only }) {
    const seesAll = roleCan(ctx.session, "tasks.view");
    const mineOnly = mine_only || !seesAll;
    const tasks = await prisma.task.findMany({
      where: {
        schoolId: ctx.schoolId,
        status: { notIn: [...RESOLVED_TASK_STATUSES] },
        ...(mineOnly ? { assignedToId: ctx.session.userId } : {}),
        ...(overdue_only ? { dueDate: { lt: ctx.today } } : {}),
      },
      include: { assignedTo: { include: { staff: { select: { firstName: true, lastName: true } } } } },
      orderBy: [{ dueDate: "asc" }],
      take: MAX_LIST,
    });
    return {
      scope: mineOnly ? "tasks assigned to you" : "whole school",
      count: tasks.length,
      tasks: tasks.map((t) => ({
        title: t.title,
        status: t.status,
        priority: t.priority,
        dueDate: t.dueDate ? iso(t.dueDate) : null,
        overdue: !!t.dueDate && t.dueDate < ctx.today,
        assignedTo: mineOnly ? "you" : t.assignedTo?.staff ? fullName(t.assignedTo.staff) : (t.assignedTo?.email ?? "unassigned"),
      })),
    };
  },
});

async function scopedMarks(ctx: Ctx) {
  const [yearId, pairs] = await Promise.all([currentAcademicYearId(ctx.schoolId), teachingPairs(ctx)]);
  if (pairs !== null && pairs.length === 0) return { marks: [], restricted: true };
  const marks = await prisma.examMark.findMany({
    where: {
      schoolId: ctx.schoolId,
      isAbsent: false,
      marksObtained: { not: null },
      examSubject: {
        exam: { ...(yearId ? { academicYearId: yearId } : {}) },
        ...(pairs ? { OR: pairs } : {}),
      },
    },
    select: {
      marksObtained: true,
      student: { select: { firstName: true, lastName: true, status: true, class: { select: { name: true } }, section: { select: { name: true } } } },
      examSubject: {
        select: {
          maxMarks: true,
          subject: { select: { name: true } },
          exam: { select: { name: true } },
        },
      },
    },
  });
  return { marks, restricted: pairs !== null };
}

const weakSubjects = tool({
  name: "weak_subjects",
  description: "Subjects whose average exam score this academic year is below a percentage. Teachers only see subjects and classes they teach.",
  parameters: {
    type: "object",
    properties: { below_percent: { type: "number", description: "Average threshold (1-100). Default 50." } },
    additionalProperties: false,
  },
  schema: z.object({ below_percent: z.number().min(1).max(100).default(50) }),
  available: staffCan("exams.view"),
  async run(ctx, { below_percent }) {
    const { marks, restricted } = await scopedMarks(ctx);
    const bySubject = new Map<string, { sum: number; n: number }>();
    for (const m of marks) {
      const e = bySubject.get(m.examSubject.subject.name) ?? { sum: 0, n: 0 };
      e.sum += markPct(m);
      e.n += 1;
      bySubject.set(m.examSubject.subject.name, e);
    }
    const all = [...bySubject.entries()].map(([subject, e]) => ({ subject, averagePercent: round1(e.sum / e.n), results: e.n }));
    return {
      scope: restricted ? "subjects and classes you teach" : "whole school",
      thresholdPercent: below_percent,
      subjectsWithMarks: all.length,
      weakSubjects: all.filter((s) => s.averagePercent < below_percent).sort((a, b) => a.averagePercent - b.averagePercent),
    };
  },
});

const studentsBelowMarks = tool({
  name: "students_below_marks",
  description:
    "List students who scored below a percentage in exams this academic year, optionally for one subject (e.g. Mathematics). Teachers only see subjects and classes they teach.",
  parameters: {
    type: "object",
    properties: {
      subject: { type: "string", description: "Subject name or part of it, e.g. 'math'. Omit for all subjects." },
      below_percent: { type: "number", description: "Score threshold (1-100). Default 40." },
    },
    additionalProperties: false,
  },
  schema: z.object({ subject: z.string().trim().max(60).optional(), below_percent: z.number().min(1).max(100).default(40) }),
  available: staffCan("exams.view"),
  async run(ctx, { subject, below_percent }) {
    const { marks, restricted } = await scopedMarks(ctx);
    const wanted = subject?.toLowerCase();
    const rows = marks
      .filter((m) => m.student.status === "ACTIVE")
      .filter((m) => !wanted || m.examSubject.subject.name.toLowerCase().includes(wanted))
      .map((m) => ({
        student: fullName(m.student),
        class: `${m.student.class.name} ${m.student.section.name}`,
        subject: m.examSubject.subject.name,
        exam: m.examSubject.exam.name,
        scorePercent: round1(markPct(m)),
      }))
      .filter((r) => r.scorePercent < below_percent)
      .sort((a, b) => a.scorePercent - b.scorePercent);
    return {
      scope: restricted ? "subjects and classes you teach" : "whole school",
      thresholdPercent: below_percent,
      subjectFilter: subject ?? null,
      totalMatches: rows.length,
      students: rows.slice(0, MAX_LIST),
      note: restricted && marks.length === 0 ? "No marks are visible for the subjects/classes you teach." : undefined,
    };
  },
});

// ---------------------------------------------------------------------------
// Parent / student tools — limited to the user's own linked students
// ---------------------------------------------------------------------------

const myHomework = tool({
  name: "my_children_homework",
  description: "Upcoming homework not yet submitted, for the user's own child/children (or themself if a student).",
  parameters: noParams,
  schema: z.object({}),
  available: (s) => familyRole(s) && roleCan(s, "homework.view"),
  async run(ctx) {
    const students = await linkedStudents(ctx);
    if (students.length === 0) return { note: "No linked student was found for your account." };
    const result = await Promise.all(
      students.map(async (st) => {
        const hw = await prisma.homework.findMany({
          where: {
            schoolId: ctx.schoolId,
            sectionId: st.sectionId,
            dueDate: { gte: ctx.today },
            submissions: { none: { studentId: st.id, submittedAt: { not: null } } },
          },
          include: { subject: true },
          orderBy: { dueDate: "asc" },
          take: 10,
        });
        return {
          student: fullName(st),
          class: `${st.class.name} ${st.section.name}`,
          homework: hw.map((h) => ({ title: h.title, subject: h.subject.name, dueDate: iso(h.dueDate), instructions: h.instructions?.slice(0, 300) ?? null })),
        };
      })
    );
    return { children: result };
  },
});

const myNextExam = tool({
  name: "my_children_next_exam",
  description: "The next upcoming exam papers for the user's own child/children (or themself if a student).",
  parameters: noParams,
  schema: z.object({}),
  available: (s) => familyRole(s) && roleCan(s, "exams.view"),
  async run(ctx) {
    const students = await linkedStudents(ctx);
    if (students.length === 0) return { note: "No linked student was found for your account." };
    const result = await Promise.all(
      students.map(async (st) => {
        const papers = await prisma.examSubject.findMany({
          where: {
            schoolId: ctx.schoolId,
            classId: st.classId,
            examDate: { gte: ctx.today },
            exam: { status: { in: ["SCHEDULED", "ONGOING"] } },
          },
          include: { subject: true, exam: true },
          orderBy: { examDate: "asc" },
          take: 6,
        });
        return {
          student: fullName(st),
          class: st.class.name,
          upcoming: papers.map((p) => ({
            exam: p.exam.name,
            subject: p.subject.name,
            date: p.examDate ? iso(p.examDate) : null,
            time: p.startTime && p.endTime ? `${p.startTime}-${p.endTime}` : null,
            maxMarks: Number(p.maxMarks),
          })),
        };
      })
    );
    return { children: result };
  },
});

const myFees = tool({
  name: "my_children_fees",
  description: "Pending and overdue fees for the user's own child/children (or themself if a student).",
  parameters: noParams,
  schema: z.object({}),
  available: (s) => familyRole(s) && roleCan(s, "fees.view"),
  async run(ctx) {
    const students = await linkedStudents(ctx);
    if (students.length === 0) return { note: "No linked student was found for your account." };
    const result = await Promise.all(
      students.map(async (st) => {
        const items = await prisma.studentFeeItem.findMany({
          where: { schoolId: ctx.schoolId, studentId: st.id, status: { in: ["PENDING", "PARTIAL", "OVERDUE"] } },
          include: { feeCategory: true },
          orderBy: { dueDate: "asc" },
        });
        const open = items
          .map((i) => ({ item: i, balance: outstandingAmount(i) }))
          .filter((x) => x.balance > 0);
        return {
          student: fullName(st),
          currency: "INR",
          totalPending: Math.round(open.reduce((s, x) => s + x.balance, 0)),
          overdueAmount: Math.round(open.filter((x) => x.item.dueDate < ctx.today).reduce((s, x) => s + x.balance, 0)),
          installments: open.slice(0, 10).map((x) => ({
            fee: `${x.item.feeCategory.name} — ${x.item.installmentLabel}`,
            dueDate: iso(x.item.dueDate),
            balance: Math.round(x.balance),
            overdue: x.item.dueDate < ctx.today,
          })),
        };
      })
    );
    return { children: result };
  },
});

// ---------------------------------------------------------------------------
// Library & labs
// ---------------------------------------------------------------------------

const librarySummary = tool({
  name: "library_summary",
  description:
    "School library status: number of titles and copies, books on loan, overdue loans (book, borrower, class, days late) and unpaid fines.",
  parameters: noParams,
  schema: z.object({}),
  available: staffCan("library.view"),
  async run(ctx) {
    const [books, onLoan, overdue, unpaid] = await Promise.all([
      prisma.libraryBook.aggregate({ where: { schoolId: ctx.schoolId }, _count: true, _sum: { totalCopies: true } }),
      prisma.libraryLoan.count({ where: { schoolId: ctx.schoolId, status: "ISSUED" } }),
      prisma.libraryLoan.findMany({
        where: { schoolId: ctx.schoolId, status: "ISSUED", dueOn: { lt: ctx.today } },
        include: {
          book: { select: { title: true } },
          student: { include: { class: true, section: true } },
          staff: { select: { firstName: true, lastName: true } },
        },
        orderBy: { dueOn: "asc" },
        take: MAX_LIST,
      }),
      prisma.libraryLoan.aggregate({
        where: { schoolId: ctx.schoolId, status: { not: "ISSUED" }, finePaid: false, fineAmount: { gt: 0 } },
        _sum: { fineAmount: true },
        _count: true,
      }),
    ]);
    const overdueCount = await prisma.libraryLoan.count({ where: { schoolId: ctx.schoolId, status: "ISSUED", dueOn: { lt: ctx.today } } });
    return {
      titles: books._count,
      copies: books._sum.totalCopies ?? 0,
      onLoan,
      overdueCount,
      overdue: overdue.map((l) => ({
        book: l.book.title,
        borrower: l.student ? fullName(l.student) : l.staff ? fullName(l.staff) : null,
        class: l.student ? `${l.student.class.name} ${l.student.section.name}` : "Staff",
        dueDate: iso(l.dueOn),
        daysLate: Math.round((ctx.today.getTime() - l.dueOn.getTime()) / 86_400_000),
      })),
      truncated: overdueCount > overdue.length,
      unpaidFines: { currency: "INR", loans: unpaid._count, total: Math.round(Number(unpaid._sum.fineAmount ?? 0)) },
    };
  },
});

const myLibraryBooks = tool({
  name: "my_library_books",
  description:
    "Library books currently borrowed by the user (or, for a parent, by their children): title, due date, whether overdue, and any unpaid fine.",
  parameters: noParams,
  schema: z.object({}),
  available: (s) => !!s.schoolId && roleCan(s, "library.viewOwn"),
  async run(ctx) {
    const borrowers: { name: string | null; where: Prisma.LibraryLoanWhereInput }[] = familyRole(ctx.session)
      ? (await linkedStudents(ctx)).map((st) => ({ name: fullName(st), where: { studentId: st.id } }))
      : ctx.session.staffId
        ? [{ name: null, where: { staffId: ctx.session.staffId } }]
        : [];
    if (borrowers.length === 0) return { note: "No library borrower is linked to your account." };
    const result = await Promise.all(
      borrowers.map(async (b) => {
        const loans = await prisma.libraryLoan.findMany({
          where: { schoolId: ctx.schoolId, ...b.where, OR: [{ status: "ISSUED" }, { finePaid: false, fineAmount: { gt: 0 } }] },
          include: { book: { select: { title: true } } },
          orderBy: { dueOn: "asc" },
          take: MAX_LIST,
        });
        return {
          borrower: b.name ?? "you",
          books: loans.map((l) => ({
            title: l.book.title,
            status: l.status === "ISSUED" ? (l.dueOn < ctx.today ? "overdue" : "borrowed") : l.status.toLowerCase(),
            dueDate: iso(l.dueOn),
            unpaidFine: !l.finePaid && Number(l.fineAmount) > 0 ? Math.round(Number(l.fineAmount)) : 0,
          })),
        };
      })
    );
    return { currency: "INR", borrowers: result };
  },
});

const labsOverview = tool({
  name: "labs_overview",
  description:
    "The school's labs (computer, physics, chemistry, biology…): in-charge, sessions booked for the next 7 days, and damaged equipment in each lab.",
  parameters: noParams,
  schema: z.object({}),
  available: staffCan("labs.view"),
  async run(ctx) {
    const weekEnd = new Date(ctx.today);
    weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);
    const labs = await prisma.lab.findMany({
      where: { schoolId: ctx.schoolId },
      include: {
        inCharge: { select: { firstName: true, lastName: true } },
        equipment: { where: { damagedQuantity: { gt: 0 } }, select: { name: true, quantity: true, damagedQuantity: true } },
        bookings: {
          where: { date: { gte: ctx.today, lt: weekEnd } },
          include: { section: { include: { class: true } } },
          orderBy: [{ date: "asc" }, { startTime: "asc" }],
          take: 15,
        },
      },
      orderBy: { name: "asc" },
    });
    return {
      labs: labs.map((l) => ({
        name: l.name,
        type: l.type.toLowerCase(),
        open: l.isActive,
        inCharge: l.inCharge ? fullName(l.inCharge) : null,
        upcomingSessions: l.bookings.map((b) => ({
          date: iso(b.date),
          time: `${b.startTime}-${b.endTime}`,
          class: b.section ? `${b.section.class.name} ${b.section.name}` : null,
          purpose: b.purpose,
        })),
        damagedEquipment: l.equipment.map((e) => ({ item: e.name, damaged: e.damagedQuantity, total: e.quantity })),
      })),
    };
  },
});

// ---------------------------------------------------------------------------
// Registry + execution
// ---------------------------------------------------------------------------

const TOOLS = [
  attendanceToday,
  lowestAttendanceClasses,
  studentsBelowAttendance,
  teachersOnLeave,
  feeOutstandingSummary,
  listTasks,
  weakSubjects,
  studentsBelowMarks,
  myHomework,
  myNextExam,
  myFees,
  librarySummary,
  myLibraryBooks,
  labsOverview,
  ...PEOPLE_TOOLS,
  ...ACADEMIC_TOOLS,
  ...FAMILY_TOOLS,
  ...OPERATIONS_TOOLS,
  ...PRINCIPAL_TOOLS,
] as const;

type AnyTool = (typeof TOOLS)[number];

export function toolsForSession(session: SessionPayload): AnyTool[] {
  if (!roleCan(session, "ai.use")) return [];
  return TOOLS.filter((t) => t.available(session));
}

export function toolSpecs(session: SessionPayload) {
  return toolsForSession(session).map((t) => ({
    name: t.name,
    description: t.description,
    parametersJsonSchema: t.parameters,
  }));
}

export async function executeTool(session: SessionPayload, name: string, rawArguments: string): Promise<unknown> {
  const def = toolsForSession(session).find((t) => t.name === name);
  if (!def || !session.schoolId) return { error: "This tool is not available to your role." };

  let parsedJson: unknown = {};
  try {
    parsedJson = rawArguments ? JSON.parse(rawArguments) : {};
  } catch {
    return { error: "Arguments were not valid JSON." };
  }
  const parsed = def.schema.safeParse(parsedJson);
  if (!parsed.success) return { error: `Invalid arguments: ${parsed.error.issues[0]?.message ?? "unknown"}` };

  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  try {
    // The union of tool arg types can't be narrowed by name here; each schema was already validated above.
    return await (def.run as (ctx: Ctx, args: unknown) => Promise<unknown>)({ session, schoolId: session.schoolId, today }, parsed.data);
  } catch (err) {
    console.error(`[assistant] tool ${name} failed`, err);
    return { error: "The data could not be retrieved right now." };
  }
}

export function assistantRoleLabel(session: SessionPayload) {
  return ROLE_LABELS[session.role];
}
