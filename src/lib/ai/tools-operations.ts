import "server-only";

import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { outstandingAmount } from "@/lib/fees";
import { roleCan } from "@/lib/rbac";
import { studentLeaveReviewScope } from "@/lib/student-leave";
import {
  MAX_LIST,
  tool,
  staffCan,
  anyoneCan,
  noParams,
  classParams,
  classSchema,
  dateSchema,
  parseDate,
  daysAfter,
  iso,
  rupees,
  fullName,
  classLabel,
  resolveClassFilter,
  currentAcademicYearId,
} from "./toolkit";

// ---------------------------------------------------------------------------
// Fees, transport, alerts, leave, messages, notifications and the library catalogue
// ---------------------------------------------------------------------------

const feeCollections = tool({
  name: "fee_collections",
  description:
    "Fees collected in a date range (default: this month so far): total, number of payments, split by payment mode, refunds, and a day-by-day breakdown. Use for 'how much fee was collected today/this week/in August'.",
  parameters: {
    type: "object",
    properties: {
      from: { type: "string", description: "YYYY-MM-DD. Default the 1st of this month." },
      to: { type: "string", description: "YYYY-MM-DD. Default today." },
    },
    additionalProperties: false,
  },
  schema: z.object({ from: dateSchema.optional(), to: dateSchema.optional() }),
  available: staffCan("fees.view"),
  async run(ctx, { from, to }) {
    const end = to ? parseDate(to) : ctx.today;
    const start = from ? parseDate(from) : new Date(Date.UTC(ctx.today.getUTCFullYear(), ctx.today.getUTCMonth(), 1));
    if (start > end) return { error: "'from' is after 'to'." };
    const where: Prisma.FeePaymentWhereInput = { schoolId: ctx.schoolId, paymentDate: { gte: start, lte: end }, status: { not: "FAILED" } };
    const [byMode, byDay, refunds] = await Promise.all([
      prisma.feePayment.groupBy({ by: ["mode"], where, _sum: { amount: true }, _count: true }),
      prisma.feePayment.groupBy({ by: ["paymentDate"], where, _sum: { amount: true }, _count: true, orderBy: { paymentDate: "asc" } }),
      prisma.feeRefund.aggregate({
        where: { schoolId: ctx.schoolId, status: "COMPLETED", processedAt: { gte: start, lt: daysAfter(end, 1) } },
        _sum: { amount: true },
        _count: true,
      }),
    ]);
    const total = byMode.reduce((s, g) => s + Number(g._sum.amount ?? 0), 0);
    return {
      currency: "INR",
      from: iso(start),
      to: iso(end),
      totalCollected: rupees(total),
      payments: byMode.reduce((s, g) => s + g._count, 0),
      byMode: byMode.map((g) => ({ mode: g.mode.toLowerCase().replace("_", " "), amount: rupees(g._sum.amount), payments: g._count })),
      refunded: { amount: rupees(refunds._sum.amount), count: refunds._count },
      daily: byDay.length <= 31 ? byDay.map((d) => ({ date: iso(d.paymentDate), amount: rupees(d._sum.amount), payments: d._count })) : "range too long for a daily breakdown",
    };
  },
});

const feeDefaulters = tool({
  name: "fee_defaulters",
  description:
    "Students who owe fees, largest balance first: name, class, outstanding amount, overdue amount and oldest unpaid due date. Filter by class/section, overdue-only, or a minimum amount.",
  parameters: {
    type: "object",
    properties: {
      ...classParams,
      overdue_only: { type: "boolean", description: "Only students with a balance past its due date. Default true." },
      min_amount: { type: "number", description: "Only balances of at least this many rupees." },
    },
    additionalProperties: false,
  },
  schema: z.object({ ...classSchema, overdue_only: z.boolean().default(true), min_amount: z.number().min(0).default(0) }),
  available: staffCan("fees.view"),
  async run(ctx, { overdue_only, min_amount, ...args }) {
    const filter = await resolveClassFilter(ctx, args);
    if (filter && "error" in filter) return filter;
    const items = await prisma.studentFeeItem.findMany({
      where: {
        schoolId: ctx.schoolId,
        status: { in: ["PENDING", "PARTIAL", "OVERDUE"] },
        student: { status: "ACTIVE", ...(filter ? { classId: filter.classId, ...(filter.sectionId ? { sectionId: filter.sectionId } : {}) } : {}) },
      },
      include: { student: { include: { class: true, section: true } } },
    });
    const byStudent = new Map<string, { name: string; class: string; outstanding: number; overdue: number; oldestDue: Date | null }>();
    for (const i of items) {
      const balance = outstandingAmount(i);
      if (balance <= 0) continue;
      const e = byStudent.get(i.studentId) ?? { name: fullName(i.student), class: classLabel(i.student), outstanding: 0, overdue: 0, oldestDue: null };
      e.outstanding += balance;
      if (i.dueDate < ctx.today) {
        e.overdue += balance;
        if (!e.oldestDue || i.dueDate < e.oldestDue) e.oldestDue = i.dueDate;
      }
      byStudent.set(i.studentId, e);
    }
    const rows = [...byStudent.values()]
      .filter((e) => (!overdue_only || e.overdue > 0) && e.outstanding >= min_amount)
      .sort((a, b) => b.outstanding - a.outstanding);
    return {
      currency: "INR",
      scope: filter?.label ?? "whole school",
      studentsCount: rows.length,
      totalOutstanding: rupees(rows.reduce((s, r) => s + r.outstanding, 0)),
      truncated: rows.length > MAX_LIST,
      students: rows.slice(0, MAX_LIST).map((r) => ({
        name: r.name,
        class: r.class,
        outstanding: rupees(r.outstanding),
        overdue: rupees(r.overdue),
        oldestOverdueDate: r.oldestDue ? iso(r.oldestDue) : null,
      })),
    };
  },
});

const feeStructure = tool({
  name: "fee_structure",
  description: "The fee structure for a class this academic year: each fee head and installment with amount and due date, and the yearly total. Also lists active concessions and late fee rules.",
  parameters: { type: "object", properties: { class: classParams.class }, required: ["class"], additionalProperties: false },
  schema: z.object({ class: z.string().trim().min(1).max(40) }),
  available: staffCan("fees.view"),
  async run(ctx, args) {
    const filter = await resolveClassFilter(ctx, args);
    if (!filter || "error" in filter) return filter ?? { error: "Which class?" };
    const yearId = await currentAcademicYearId(ctx.schoolId);
    const [structures, concessions, lateRules] = await Promise.all([
      prisma.feeStructure.findMany({
        where: { schoolId: ctx.schoolId, classId: filter.classId, ...(yearId ? { academicYearId: yearId } : {}) },
        include: { items: { include: { feeCategory: true }, orderBy: { dueDate: "asc" } } },
      }),
      prisma.feeConcession.findMany({ where: { schoolId: ctx.schoolId, isActive: true } }),
      prisma.lateFeeRule.findMany({ where: { schoolId: ctx.schoolId, isActive: true } }),
    ]);
    const value = (v: { valueType: string; value: unknown }) => (v.valueType === "PERCENTAGE" ? `${Number(v.value)}%` : `₹${rupees(v.value)}`);
    return {
      currency: "INR",
      class: filter.label,
      structures: structures.map((s) => ({
        name: s.name,
        yearlyTotal: rupees(s.items.reduce((sum, i) => sum + Number(i.amount), 0)),
        items: s.items.map((i) => ({ fee: i.feeCategory.name, installment: i.installmentLabel, amount: rupees(i.amount), dueDate: iso(i.dueDate) })),
      })),
      note: structures.length === 0 ? "No fee structure is set up for this class this year." : undefined,
      concessions: concessions.map((c) => ({ name: c.name, type: c.type.toLowerCase(), value: value(c) })),
      lateFeeRules: lateRules.map((r) => ({ name: r.name, graceDays: r.gracePeriodDays, value: value(r) })),
    };
  },
});

const transportOverview = tool({
  name: "transport_overview",
  description:
    "School transport: every route with its vehicle, driver, number of stops and students; vehicles in maintenance; insurance, fitness and driving licences expiring within 30 days. Give a route name to get its stops, timings and students.",
  parameters: {
    type: "object",
    properties: { route: { type: "string", description: "Route name (or part of it) to see its stops and students." } },
    additionalProperties: false,
  },
  schema: z.object({ route: z.string().trim().max(60).optional() }),
  available: staffCan("transport.view"),
  async run(ctx, { route }) {
    const soon = daysAfter(ctx.today, 30);
    if (route) {
      const r = await prisma.transportRoute.findFirst({
        where: { schoolId: ctx.schoolId, name: { contains: route, mode: "insensitive" } },
        include: {
          vehicle: true,
          driver: true,
          stops: { orderBy: { sequence: "asc" }, include: { students: { include: { student: { include: { class: true, section: true } } } } } },
        },
      });
      if (!r) return { note: `No route matches "${route}".` };
      return {
        route: r.name,
        active: r.isActive,
        vehicle: r.vehicle ? { registration: r.vehicle.registrationNumber, capacity: r.vehicle.capacity, status: r.vehicle.status.toLowerCase() } : null,
        driver: r.driver ? { name: r.driver.name, phone: r.driver.phone } : null,
        attendant: r.attendantName,
        stops: r.stops.map((s) => ({
          stop: s.name,
          pickupTime: s.pickupTime,
          dropTime: s.dropTime,
          students: s.students.map((st) => `${fullName(st.student)} (${classLabel(st.student)})`),
        })),
      };
    }
    const [routes, vehicles, drivers] = await Promise.all([
      prisma.transportRoute.findMany({
        where: { schoolId: ctx.schoolId },
        include: { vehicle: { select: { registrationNumber: true, capacity: true } }, driver: { select: { name: true, phone: true } }, _count: { select: { stops: true, students: true } } },
        orderBy: { name: "asc" },
      }),
      prisma.vehicle.findMany({ where: { schoolId: ctx.schoolId, status: { not: "RETIRED" } } }),
      prisma.driver.findMany({ where: { schoolId: ctx.schoolId, isActive: true, licenseExpiry: { lte: soon } } }),
    ]);
    return {
      routes: routes.map((r) => ({
        route: r.name,
        active: r.isActive,
        vehicle: r.vehicle?.registrationNumber ?? null,
        capacity: r.vehicle?.capacity ?? null,
        driver: r.driver ? `${r.driver.name} (${r.driver.phone})` : null,
        stops: r._count.stops,
        students: r._count.students,
      })),
      inMaintenance: vehicles.filter((v) => v.status === "MAINTENANCE").map((v) => v.registrationNumber),
      expiringWithin30Days: [
        ...vehicles.filter((v) => v.insuranceExpiry && v.insuranceExpiry <= soon).map((v) => ({ item: `${v.registrationNumber} insurance`, date: iso(v.insuranceExpiry!) })),
        ...vehicles.filter((v) => v.fitnessExpiry && v.fitnessExpiry <= soon).map((v) => ({ item: `${v.registrationNumber} fitness certificate`, date: iso(v.fitnessExpiry!) })),
        ...drivers.map((d) => ({ item: `${d.name}'s driving licence`, date: iso(d.licenseExpiry!) })),
      ].sort((a, b) => a.date.localeCompare(b.date)),
    };
  },
});

const openAlerts = tool({
  name: "open_alerts",
  description: "Open automated alerts (low attendance, repeated absence, overdue fees, overdue tasks, syllabus behind, exam score drops), most severe first, with counts per type.",
  parameters: {
    type: "object",
    properties: {
      type: { type: "string", enum: ["LOW_ATTENDANCE", "REPEATED_ABSENCE", "FEE_OVERDUE", "TASK_OVERDUE", "SYLLABUS_BEHIND", "EXAM_DROP", "BEHAVIOUR_CONCERN"], description: "Only this kind of alert." },
    },
    additionalProperties: false,
  },
  schema: z.object({ type: z.enum(["LOW_ATTENDANCE", "REPEATED_ABSENCE", "FEE_OVERDUE", "TASK_OVERDUE", "SYLLABUS_BEHIND", "EXAM_DROP", "BEHAVIOUR_CONCERN"]).optional() }),
  available: staffCan("alerts.view"),
  async run(ctx, { type }) {
    const where: Prisma.AlertWhereInput = { schoolId: ctx.schoolId, status: "OPEN", ...(type ? { type } : {}) };
    const [byType, alerts] = await Promise.all([
      prisma.alert.groupBy({ by: ["type"], where, _count: true }),
      prisma.alert.findMany({ where, orderBy: [{ severity: "desc" }, { updatedAt: "desc" }], take: MAX_LIST }),
    ]);
    const total = byType.reduce((s, g) => s + g._count, 0);
    return {
      openAlerts: total,
      byType: Object.fromEntries(byType.map((g) => [g.type.toLowerCase(), g._count])),
      truncated: total > alerts.length,
      alerts: alerts.map((a) => ({ severity: a.severity.toLowerCase(), type: a.type.toLowerCase(), title: a.title, message: a.message, since: iso(a.createdAt) })),
    };
  },
});

const myLeave = tool({
  name: "my_leave",
  description: "The user's own leave: balance per leave type this academic year (allocated, used, remaining) and their recent leave requests with status.",
  parameters: noParams,
  schema: z.object({}),
  available: (s) => staffCan("leave.apply")(s) && !!s.staffId,
  async run(ctx) {
    const staffId = ctx.session.staffId!;
    const yearId = await currentAcademicYearId(ctx.schoolId);
    const [balances, requests] = await Promise.all([
      prisma.leaveBalance.findMany({ where: { schoolId: ctx.schoolId, staffId, ...(yearId ? { academicYearId: yearId } : {}) }, include: { leaveType: true } }),
      prisma.leaveRequest.findMany({ where: { schoolId: ctx.schoolId, staffId }, include: { leaveType: true }, orderBy: { startDate: "desc" }, take: 10 }),
    ]);
    return {
      balances: balances.map((b) => ({ type: b.leaveType.name, allocated: b.allocated, used: b.used, remaining: b.allocated - b.used })),
      recentRequests: requests.map((r) => ({ type: r.leaveType.name, from: iso(r.startDate), to: iso(r.endDate), days: r.days, status: r.status.toLowerCase(), reviewComment: r.reviewComment })),
    };
  },
});

const pendingLeaveRequests = tool({
  name: "pending_leave_requests",
  description:
    "Leave requests waiting for a decision: staff leave (for approvers) and student leave sent by parents (teachers see their class-teacher section). Also upcoming approved staff leave for the next 7 days.",
  parameters: noParams,
  schema: z.object({}),
  available: (s) => staffCan("leave.approve")(s) || staffCan("leave.approveStudent")(s),
  async run(ctx) {
    const canStaff = roleCan(ctx.session, "leave.approve");
    const canStudent = roleCan(ctx.session, "leave.approveStudent");
    const [staffPending, upcoming, studentPending] = await Promise.all([
      canStaff
        ? prisma.leaveRequest.findMany({ where: { schoolId: ctx.schoolId, status: "PENDING" }, include: { staff: true, leaveType: true }, orderBy: { startDate: "asc" }, take: MAX_LIST })
        : null,
      canStaff
        ? prisma.leaveRequest.findMany({
            where: { schoolId: ctx.schoolId, status: "APPROVED", startDate: { lte: daysAfter(ctx.today, 7) }, endDate: { gte: ctx.today } },
            include: { staff: true, leaveType: true },
            orderBy: { startDate: "asc" },
            take: MAX_LIST,
          })
        : null,
      canStudent
        ? prisma.studentLeaveRequest.findMany({
            where: { ...studentLeaveReviewScope(ctx.session), status: "PENDING" },
            include: { student: { include: { class: true, section: true } } },
            orderBy: { startDate: "asc" },
            take: MAX_LIST,
          })
        : null,
    ]);
    const staffRow = (r: NonNullable<typeof staffPending>[number]) => ({
      name: fullName(r.staff),
      designation: r.staff.designation,
      type: r.leaveType.name,
      from: iso(r.startDate),
      to: iso(r.endDate),
      days: r.days,
      reason: r.reason.slice(0, 200),
    });
    return {
      staffLeavePending: staffPending?.map(staffRow) ?? "not available to your role",
      staffLeaveApprovedNext7Days: upcoming?.map(staffRow) ?? "not available to your role",
      studentLeavePending:
        studentPending?.map((r) => ({ student: fullName(r.student), class: classLabel(r.student), from: iso(r.startDate), to: iso(r.endDate), days: r.days, reason: r.reason.slice(0, 200) })) ??
        "not available to your role",
    };
  },
});

const myMessages = tool({
  name: "my_messages",
  description: "The user's own parent–teacher messages: number unread, and the latest messages (who, about which student, when, and the text).",
  parameters: { type: "object", properties: { unread_only: { type: "boolean", description: "Only unread messages." } }, additionalProperties: false },
  schema: z.object({ unread_only: z.boolean().default(false) }),
  available: anyoneCan("messages.view"),
  async run(ctx, { unread_only }) {
    const me = ctx.session.userId;
    const sender = { select: { email: true, staff: { select: { firstName: true, lastName: true } }, guardian: { select: { firstName: true, lastName: true } } } } as const;
    const [unread, messages] = await Promise.all([
      prisma.message.count({ where: { schoolId: ctx.schoolId, recipientId: me, readAt: null } }),
      prisma.message.findMany({
        where: { schoolId: ctx.schoolId, ...(unread_only ? { recipientId: me, readAt: null } : { OR: [{ senderId: me }, { recipientId: me }] }) },
        include: { sender, student: { select: { firstName: true, lastName: true } } },
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
    ]);
    const nameOf = (u: { email: string; staff: { firstName: string; lastName: string } | null; guardian: { firstName: string; lastName: string } | null }) =>
      u.staff ? fullName(u.staff) : u.guardian ? fullName(u.guardian) : u.email;
    return {
      unread,
      messages: messages.map((m) => ({
        from: m.senderId === me ? "you" : nameOf(m.sender),
        aboutStudent: fullName(m.student),
        sent: m.createdAt.toISOString().slice(0, 16).replace("T", " ") + " UTC",
        unread: m.recipientId === me && !m.readAt,
        text: m.body.slice(0, 300),
      })),
    };
  },
});

const myNotifications = tool({
  name: "my_notifications",
  description: "The user's own in-app notifications (fees, homework, exams, notices, alerts…), newest first, and how many are unread.",
  parameters: { type: "object", properties: { unread_only: { type: "boolean", description: "Only unread notifications." } }, additionalProperties: false },
  schema: z.object({ unread_only: z.boolean().default(false) }),
  available: (s) => !!s.schoolId,
  async run(ctx, { unread_only }) {
    const where: Prisma.NotificationRecipientWhereInput = { userId: ctx.session.userId, notification: { schoolId: ctx.schoolId } };
    const [unread, rows] = await Promise.all([
      prisma.notificationRecipient.count({ where: { ...where, readAt: null } }),
      prisma.notificationRecipient.findMany({
        where: { ...where, ...(unread_only ? { readAt: null } : {}) },
        include: { notification: true },
        orderBy: { notification: { createdAt: "desc" } },
        take: 15,
      }),
    ]);
    return {
      unread,
      notifications: rows.map((r) => ({
        category: r.notification.category.toLowerCase(),
        title: r.notification.title,
        text: r.notification.body.slice(0, 300),
        date: iso(r.notification.createdAt),
        unread: !r.readAt,
      })),
    };
  },
});

const libraryCatalogue = tool({
  name: "library_catalogue",
  description: "Search the library catalogue by title or author: copies held, copies available now, shelf and section, and who has the borrowed copies.",
  parameters: {
    type: "object",
    properties: { query: { type: "string", description: "Title or author (or part of it)." } },
    required: ["query"],
    additionalProperties: false,
  },
  schema: z.object({ query: z.string().trim().min(1).max(80) }),
  available: staffCan("library.view"),
  async run(ctx, { query }) {
    const books = await prisma.libraryBook.findMany({
      where: {
        schoolId: ctx.schoolId,
        OR: [{ title: { contains: query, mode: "insensitive" } }, { author: { contains: query, mode: "insensitive" } }, { isbn: query }],
      },
      include: {
        section: { select: { name: true } },
        loans: {
          where: { status: "ISSUED" },
          include: { student: { include: { class: true, section: true } }, staff: { select: { firstName: true, lastName: true } } },
        },
      },
      orderBy: { title: "asc" },
      take: 15,
    });
    return {
      count: books.length,
      books: books.map((b) => ({
        title: b.title,
        author: b.author,
        copies: b.totalCopies,
        available: Math.max(0, b.totalCopies - b.loans.length),
        shelf: b.shelf,
        section: b.section?.name ?? null,
        borrowedBy: b.loans.map((l) => ({
          borrower: l.student ? `${fullName(l.student)} (${classLabel(l.student)})` : l.staff ? fullName(l.staff) : null,
          dueDate: iso(l.dueOn),
          overdue: l.dueOn < ctx.today,
        })),
      })),
    };
  },
});

export const OPERATIONS_TOOLS = [
  feeCollections,
  feeDefaulters,
  feeStructure,
  transportOverview,
  openAlerts,
  myLeave,
  pendingLeaveRequests,
  myMessages,
  myNotifications,
  libraryCatalogue,
] as const;
