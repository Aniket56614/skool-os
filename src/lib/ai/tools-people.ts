import "server-only";

import { z } from "zod";
import type { Prisma, StudentStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { outstandingAmount } from "@/lib/fees";
import { roleCan, ROLE_LABELS } from "@/lib/rbac";
import { computeMonthlySummary } from "@/lib/attendance-stats";
import { WEEKDAY_LABELS } from "@/lib/weekdays";
import type { SessionPayload } from "@/lib/auth/session";
import {
  MAX_LIST,
  type Ctx,
  tool,
  staffCan,
  noParams,
  classParams,
  classSchema,
  daysBefore,
  daysAfter,
  iso,
  round1,
  rupees,
  fullName,
  classLabel,
  nameWhere,
  resolveClassFilter,
  markPct,
} from "./toolkit";

// ---------------------------------------------------------------------------
// School, students, staff, accounts and the audit trail
// ---------------------------------------------------------------------------

/**
 * The librarian holds students.view only to issue books; per the note in
 * rbac.ts the assistant gives that role library data alone, so the student
 * directory tools stay off for it.
 */
const studentDirectory = (s: SessionPayload) => staffCan("students.view")(s) && s.role !== "LIBRARIAN";

const STUDENT_STATUSES = ["ACTIVE", "INACTIVE", "TRANSFERRED", "GRADUATED", "LEFT"] as const;

const schoolInfo = tool({
  name: "school_info",
  description:
    "General school information: name, address and contact details, working days, the current academic year, and upcoming holidays. Use for questions like 'when is the next holiday' or 'is Saturday a working day'.",
  parameters: {
    type: "object",
    properties: { holiday_days_ahead: { type: "integer", description: "How far ahead to list holidays, in days (1-365). Default 90." } },
    additionalProperties: false,
  },
  schema: z.object({ holiday_days_ahead: z.number().int().min(1).max(365).default(90) }),
  available: (s) => !!s.schoolId,
  async run(ctx, { holiday_days_ahead }) {
    const [school, holidays] = await Promise.all([
      prisma.school.findUnique({ where: { id: ctx.schoolId }, include: { currentAcademicYear: true } }),
      prisma.holiday.findMany({
        where: { schoolId: ctx.schoolId, date: { gte: ctx.today, lte: daysAfter(ctx.today, holiday_days_ahead) } },
        orderBy: { date: "asc" },
        take: MAX_LIST,
      }),
    ]);
    if (!school) return { error: "School not found." };
    const year = school.currentAcademicYear;
    return {
      name: school.name,
      address: [school.address, school.city, school.state, school.pincode].filter(Boolean).join(", ") || null,
      phone: school.phone,
      email: school.email,
      website: school.website,
      workingDays: school.workingDays.map((d) => WEEKDAY_LABELS[d]),
      academicYear: year ? { name: year.name, from: iso(year.startDate), to: iso(year.endDate) } : null,
      upcomingHolidays: holidays.map((h) => ({ date: iso(h.date), day: WEEKDAY_LABELS[h.date.getUTCDay()], name: h.name })),
    };
  },
});

const classOverview = tool({
  name: "class_overview",
  description:
    "Every class and section with its class teacher and number of active students, plus school-wide student totals by status and gender. Use for 'how many students', 'who is the class teacher of 5A', 'how many sections'.",
  parameters: { type: "object", properties: { ...classParams }, additionalProperties: false },
  schema: z.object(classSchema),
  available: studentDirectory,
  async run(ctx, args) {
    const filter = await resolveClassFilter(ctx, args);
    if (filter && "error" in filter) return filter;
    const sectionWhere: Prisma.SectionWhereInput = {
      schoolId: ctx.schoolId,
      ...(filter ? { classId: filter.classId, ...(filter.sectionId ? { id: filter.sectionId } : {}) } : {}),
    };
    const studentWhere: Prisma.StudentWhereInput = {
      schoolId: ctx.schoolId,
      ...(filter ? { classId: filter.classId, ...(filter.sectionId ? { sectionId: filter.sectionId } : {}) } : {}),
    };
    const [sections, byStatus, byGender, newThisYear] = await Promise.all([
      prisma.section.findMany({
        where: sectionWhere,
        include: {
          class: true,
          classTeacher: { select: { firstName: true, lastName: true } },
          _count: { select: { students: { where: { status: "ACTIVE" } } } },
        },
        orderBy: [{ class: { order: "asc" } }, { name: "asc" }],
      }),
      prisma.student.groupBy({ by: ["status"], where: studentWhere, _count: true }),
      prisma.student.groupBy({ by: ["gender"], where: { ...studentWhere, status: "ACTIVE" }, _count: true }),
      prisma.student.count({ where: { ...studentWhere, admissionDate: { gte: daysBefore(ctx.today, 365) } } }),
    ]);
    return {
      scope: filter?.label ?? "whole school",
      activeStudents: byStatus.find((g) => g.status === "ACTIVE")?._count ?? 0,
      studentsByStatus: Object.fromEntries(byStatus.map((g) => [g.status.toLowerCase(), g._count])),
      activeByGender: Object.fromEntries(byGender.map((g) => [g.gender.toLowerCase(), g._count])),
      admittedInLast12Months: newThisYear,
      sections: sections.map((s) => ({
        class: `${s.class.name} ${s.name}`,
        classTeacher: s.classTeacher ? fullName(s.classTeacher) : null,
        activeStudents: s._count.students,
      })),
    };
  },
});

async function matchStudents(ctx: Ctx, query: string | undefined, where: Prisma.StudentWhereInput) {
  const q = query?.trim();
  return prisma.student.findMany({
    where: {
      schoolId: ctx.schoolId,
      ...where,
      ...(q ? { OR: [{ admissionNumber: { equals: q, mode: "insensitive" } }, nameWhere(q)] } : {}),
    },
    include: { class: true, section: true },
    orderBy: [{ class: { order: "asc" } }, { section: { name: "asc" } }, { firstName: "asc" }],
    take: MAX_LIST + 1,
  });
}

const findStudents = tool({
  name: "find_students",
  description:
    "Search and list students by name or admission number, class, section and status. Returns name, admission number, class, roll number. Use student_profile for one student's full details.",
  parameters: {
    type: "object",
    properties: {
      query: { type: "string", description: "Name (or part of it) or admission number. Omit to list a class." },
      ...classParams,
      status: { type: "string", enum: STUDENT_STATUSES as unknown as string[], description: "Default ACTIVE." },
    },
    additionalProperties: false,
  },
  schema: z.object({ query: z.string().trim().max(80).optional(), ...classSchema, status: z.enum(STUDENT_STATUSES).default("ACTIVE") }),
  available: studentDirectory,
  async run(ctx, { query, status, ...args }) {
    const filter = await resolveClassFilter(ctx, args);
    if (filter && "error" in filter) return filter;
    if (!query && !filter) return { error: "Give a name, admission number or class to search for." };
    const where: Prisma.StudentWhereInput = {
      status: status as StudentStatus,
      ...(filter ? { classId: filter.classId, ...(filter.sectionId ? { sectionId: filter.sectionId } : {}) } : {}),
    };
    const [students, total] = await Promise.all([
      matchStudents(ctx, query, where),
      query ? Promise.resolve(null) : prisma.student.count({ where: { schoolId: ctx.schoolId, ...where } }),
    ]);
    return {
      total: total ?? students.length,
      truncated: students.length > MAX_LIST,
      students: students.slice(0, MAX_LIST).map((s) => ({
        name: fullName(s),
        admissionNumber: s.admissionNumber,
        class: classLabel(s),
        rollNumber: s.rollNumber,
        gender: s.gender.toLowerCase(),
        status: s.status.toLowerCase(),
      })),
    };
  },
});

const studentProfile = tool({
  name: "student_profile",
  description:
    "Full details for one student found by name or admission number: class, roll number, date of birth, guardians and their phone numbers, emergency contact, transport, and — where the user's role allows — attendance for the last 30 days, fee balance and recent exam results.",
  parameters: {
    type: "object",
    properties: { student: { type: "string", description: "Student's name or admission number." }, ...classParams },
    required: ["student"],
    additionalProperties: false,
  },
  schema: z.object({ student: z.string().trim().min(1).max(80), ...classSchema }),
  available: studentDirectory,
  async run(ctx, { student, ...args }) {
    const filter = await resolveClassFilter(ctx, args);
    if (filter && "error" in filter) return filter;
    const matches = await matchStudents(ctx, student, filter ? { classId: filter.classId, ...(filter.sectionId ? { sectionId: filter.sectionId } : {}) } : {});
    if (matches.length === 0) return { note: `No student matches "${student}".` };
    if (matches.length > 1) {
      return {
        note: "Several students match. Ask the user which one they mean (or for the class).",
        matches: matches.slice(0, 10).map((s) => ({ name: fullName(s), admissionNumber: s.admissionNumber, class: classLabel(s) })),
      };
    }
    const id = matches[0].id;
    const role = ctx.session;
    const canAttendance = roleCan(role, "attendance.student.view");
    const canFees = roleCan(role, "fees.view");
    // Same staff gate as the student profile page's exam card.
    const canExams = roleCan(role, "exams.manage") || roleCan(role, "exams.enterMarks");

    const [s, attendance, feeItems, marks] = await Promise.all([
      prisma.student.findUniqueOrThrow({
        where: { id },
        include: {
          class: true,
          section: { include: { classTeacher: { select: { firstName: true, lastName: true } } } },
          house: true,
          guardians: { include: { guardian: true } },
          transport: { include: { route: true, stop: true } },
        },
      }),
      canAttendance
        ? prisma.studentAttendance.findMany({ where: { schoolId: ctx.schoolId, studentId: id, date: { gte: daysBefore(ctx.today, 29) } }, orderBy: { date: "desc" } })
        : Promise.resolve(null),
      canFees ? prisma.studentFeeItem.findMany({ where: { schoolId: ctx.schoolId, studentId: id } }) : Promise.resolve(null),
      canExams
        ? prisma.examMark.findMany({
            where: { schoolId: ctx.schoolId, studentId: id, isAbsent: false, marksObtained: { not: null } },
            include: { examSubject: { include: { subject: true, exam: true } } },
            orderBy: { examSubject: { exam: { startDate: "desc" } } },
            take: 20,
          })
        : Promise.resolve(null),
    ]);

    const summary = attendance ? computeMonthlySummary(attendance) : null;
    const balances = feeItems?.map((i) => ({ i, balance: outstandingAmount(i) })) ?? [];
    return {
      name: fullName(s),
      admissionNumber: s.admissionNumber,
      class: classLabel(s),
      rollNumber: s.rollNumber,
      classTeacher: s.section.classTeacher ? fullName(s.section.classTeacher) : null,
      status: s.status.toLowerCase(),
      gender: s.gender.toLowerCase(),
      dateOfBirth: iso(s.dob),
      admissionDate: iso(s.admissionDate),
      house: s.house?.name ?? null,
      bloodGroup: s.bloodGroup,
      phone: s.phone,
      email: s.email,
      address: s.address,
      emergencyContact: s.emergencyContactName ? { name: s.emergencyContactName, phone: s.emergencyContactPhone } : null,
      guardians: s.guardians.map((g) => ({
        name: fullName(g.guardian),
        relation: g.guardian.relation,
        phone: g.guardian.phone,
        email: g.guardian.email,
        primary: g.isPrimary,
      })),
      transport: s.transport
        ? { route: s.transport.route.name, stop: s.transport.stop.name, pickupTime: s.transport.stop.pickupTime, dropTime: s.transport.stop.dropTime }
        : null,
      attendanceLast30Days: summary
        ? {
            percent: summary.percentage,
            daysMarked: summary.totalMarked,
            absent: summary.counts.ABSENT,
            late: summary.counts.LATE,
            absentDates: attendance!.filter((a) => a.status === "ABSENT").map((a) => iso(a.date)),
          }
        : "not available to your role",
      fees: feeItems
        ? {
            currency: "INR",
            outstanding: rupees(balances.reduce((sum, b) => sum + b.balance, 0)),
            overdue: rupees(balances.filter((b) => b.balance > 0 && b.i.dueDate < ctx.today).reduce((sum, b) => sum + b.balance, 0)),
            paidSoFar: rupees(feeItems.reduce((sum, i) => sum + Number(i.paidAmount), 0)),
          }
        : "not available to your role",
      recentExamResults: marks
        ? marks.map((m) => ({
            exam: m.examSubject.exam.name,
            subject: m.examSubject.subject.name,
            marks: `${Number(m.marksObtained)}/${Number(m.examSubject.maxMarks)}`,
            percent: round1(markPct(m)),
          }))
        : "not available to your role",
    };
  },
});

const findStaff = tool({
  name: "find_staff",
  description:
    "Search the staff directory by name, designation or department (e.g. 'all maths teachers', 'phone number of Mr Verma'). Returns designation, department, phone, email, subjects and class-teacher sections. Omit every filter to list all staff.",
  parameters: {
    type: "object",
    properties: {
      query: { type: "string", description: "Name or employee ID (or part of it)." },
      designation: { type: "string", description: "e.g. 'teacher', 'accountant'." },
      department: { type: "string", description: "Department name, e.g. 'Science'." },
      subject: { type: "string", description: "Subject they teach, e.g. 'math'." },
      include_former: { type: "boolean", description: "Include staff who resigned or were terminated." },
    },
    additionalProperties: false,
  },
  schema: z.object({
    query: z.string().trim().max(80).optional(),
    designation: z.string().trim().max(60).optional(),
    department: z.string().trim().max(60).optional(),
    subject: z.string().trim().max(60).optional(),
    include_former: z.boolean().default(false),
  }),
  available: staffCan("staff.view"),
  async run(ctx, { query, designation, department, subject, include_former }) {
    const like = (v: string) => ({ contains: v, mode: "insensitive" as const });
    const where: Prisma.StaffWhereInput = {
      schoolId: ctx.schoolId,
      ...(include_former ? {} : { employmentStatus: "ACTIVE" }),
      ...(query ? { OR: [{ employeeId: { equals: query, mode: "insensitive" } }, nameWhere(query)] } : {}),
      ...(designation ? { designation: like(designation) } : {}),
      ...(department ? { department: { name: like(department) } } : {}),
      ...(subject ? { subjects: { some: { subject: { name: like(subject) } } } } : {}),
    };
    const [staff, total] = await Promise.all([
      prisma.staff.findMany({
        where,
        include: {
          department: true,
          subjects: { include: { subject: { select: { name: true } } } },
          classTeacherOf: { include: { class: true } },
          user: { select: { role: true } },
        },
        orderBy: [{ firstName: "asc" }],
        take: MAX_LIST,
      }),
      prisma.staff.count({ where }),
    ]);
    return {
      total,
      truncated: total > staff.length,
      staff: staff.map((s) => ({
        name: fullName(s),
        employeeId: s.employeeId,
        designation: s.designation,
        role: ROLE_LABELS[s.user.role],
        department: s.department?.name ?? null,
        phone: s.phone,
        email: s.email,
        joiningDate: iso(s.joiningDate),
        status: s.employmentStatus.toLowerCase(),
        subjects: s.subjects.map((x) => x.subject.name),
        classTeacherOf: s.classTeacherOf.map((sec) => `${sec.class.name} ${sec.name}`),
      })),
    };
  },
});

const staffAttendance = tool({
  name: "staff_attendance",
  description: "Staff attendance for a date (default today): how many were marked present, absent, late or on leave, and who was absent or on leave.",
  parameters: {
    type: "object",
    properties: { date: { type: "string", description: "YYYY-MM-DD. Defaults to today." } },
    additionalProperties: false,
  },
  schema: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }),
  available: staffCan("attendance.staff.view"),
  async run(ctx, { date }) {
    const day = date ? new Date(`${date}T00:00:00.000Z`) : ctx.today;
    const [records, activeStaff] = await Promise.all([
      prisma.staffAttendance.findMany({
        where: { schoolId: ctx.schoolId, date: day },
        include: { staff: { select: { firstName: true, lastName: true, designation: true } } },
      }),
      prisma.staff.count({ where: { schoolId: ctx.schoolId, employmentStatus: "ACTIVE" } }),
    ]);
    const summary = computeMonthlySummary(records);
    const away = records.filter((r) => r.status === "ABSENT" || r.status === "LEAVE" || r.status === "HALF_DAY");
    return {
      date: iso(day),
      activeStaff,
      marked: summary.totalMarked,
      notMarked: Math.max(0, activeStaff - summary.totalMarked),
      counts: Object.fromEntries(Object.entries(summary.counts).map(([k, v]) => [k.toLowerCase(), v])),
      note: summary.totalMarked === 0 ? "No staff attendance has been marked for this date." : undefined,
      absentOrOnLeave: away.slice(0, MAX_LIST).map((r) => ({ name: fullName(r.staff), designation: r.staff.designation, status: r.status.toLowerCase(), remarks: r.remarks })),
    };
  },
});

const userAccounts = tool({
  name: "user_accounts",
  description: "Login accounts in the school: how many per role, how many are deactivated, have never signed in, or still must change their password.",
  parameters: noParams,
  schema: z.object({}),
  available: staffCan("users.manage"),
  async run(ctx) {
    const where = { schoolId: ctx.schoolId };
    const [byRole, inactive, neverLoggedIn, mustChange] = await Promise.all([
      prisma.user.groupBy({ by: ["role"], where: { ...where, isActive: true }, _count: true }),
      prisma.user.count({ where: { ...where, isActive: false } }),
      prisma.user.count({ where: { ...where, isActive: true, lastLoginAt: null } }),
      prisma.user.count({ where: { ...where, isActive: true, mustChangePassword: true } }),
    ]);
    return {
      activeAccountsByRole: Object.fromEntries(byRole.map((g) => [ROLE_LABELS[g.role], g._count])),
      deactivated: inactive,
      neverSignedIn: neverLoggedIn,
      mustChangePassword: mustChange,
    };
  },
});

const recentChanges = tool({
  name: "recent_changes",
  description:
    "The audit trail of data changes (who created, updated or deleted what, and when). Filter by what changed (e.g. 'student', 'fee', 'exam') or by who made the change.",
  parameters: {
    type: "object",
    properties: {
      what: { type: "string", description: "Kind of record, e.g. 'Student', 'FeePayment'." },
      who: { type: "string", description: "Name of the person who made the change." },
      days: { type: "integer", description: "Look-back window in days (1-90). Default 7." },
    },
    additionalProperties: false,
  },
  schema: z.object({ what: z.string().trim().max(60).optional(), who: z.string().trim().max(60).optional(), days: z.number().int().min(1).max(90).default(7) }),
  available: staffCan("audit.view"),
  async run(ctx, { what, who, days }) {
    const where: Prisma.AuditLogWhereInput = {
      schoolId: ctx.schoolId,
      createdAt: { gte: daysBefore(ctx.today, days - 1) },
      ...(what ? { OR: [{ entityType: { contains: what.replace(/\s+/g, ""), mode: "insensitive" } }, { entityLabel: { contains: what, mode: "insensitive" } }] } : {}),
      ...(who ? { userName: { contains: who, mode: "insensitive" } } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, take: MAX_LIST }),
      prisma.auditLog.count({ where }),
    ]);
    return {
      windowDays: days,
      total,
      truncated: total > rows.length,
      changes: rows.map((r) => ({
        when: r.createdAt.toISOString().slice(0, 16).replace("T", " ") + " UTC",
        who: `${r.userName} (${r.userRole})`,
        action: r.action.toLowerCase(),
        record: r.entityType,
        label: r.entityLabel,
        description: r.description,
      })),
    };
  },
});

export const PEOPLE_TOOLS = [schoolInfo, classOverview, findStudents, studentProfile, findStaff, staffAttendance, userAccounts, recentChanges] as const;
