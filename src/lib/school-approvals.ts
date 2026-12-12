import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { SessionPayload } from "@/lib/auth/session";
import { ROLE_LABELS, roleCan } from "@/lib/rbac";
import { studentLeaveReviewScope } from "@/lib/student-leave";
import { CERTIFICATE_LABELS } from "@/lib/certificates";
import { longDay, dayRange } from "@/lib/school-day";

/**
 * The school's Approvals inbox: every decision waiting on a school leader,
 * from every module. (Super Admin two-person approvals live in lib/approvals.ts.)
 */

/** Each kind of decision the inbox can hold. */
export type ApprovalKind = "staffLeave" | "studentLeave" | "refund" | "admission" | "lessonPlan" | "certificate" | "concession" | "task";

export const APPROVAL_KIND_LABELS: Record<ApprovalKind, string> = {
  staffLeave: "Staff leave",
  studentLeave: "Student leave",
  refund: "Fee refunds",
  admission: "Admissions",
  lessonPlan: "Lesson plans",
  certificate: "Certificates",
  concession: "Fee concessions",
  task: "Approval tasks",
};

export type ApprovalItem = {
  kind: ApprovalKind;
  id: string;
  title: string;
  /** Who/what it's about, e.g. "Teacher · Casual leave" or "5-A". */
  subtitle: string;
  detail: string | null;
  /** Extra fact worth seeing before deciding (amount, dates…). */
  meta: string | null;
  createdAt: string;
  href: string;
  approveLabel: string;
  rejectLabel: string;
  /** A note is required when rejecting (it's sent to the person who asked). */
  rejectNeedsNote: boolean;
  /** Decided on its own page instead of inline. */
  linkOnly?: boolean;
};

const inr = (n: Prisma.Decimal | number) => `₹${Number(n).toLocaleString("en-IN")}`;
const DECISION_LIMIT = 100;

/** Who can see which parts of the inbox. */
export function approvalSources(session: SessionPayload) {
  return {
    staffLeave: roleCan(session, "leave.approve"),
    studentLeave: roleCan(session, "leave.approveStudent"),
    refund: roleCan(session, "fees.collect"),
    admission: roleCan(session, "admissions.manage"),
    lessonPlan: roleCan(session, "lessonPlans.review"),
    certificate: roleCan(session, "certificates.manage"),
    concession: roleCan(session, "fees.manage"),
    task: true,
  } satisfies Record<ApprovalKind, boolean>;
}

/** Every pending decision for this viewer, oldest first (first come, first served). */
export async function loadApprovals(session: SessionPayload): Promise<ApprovalItem[]> {
  const schoolId = session.schoolId ?? "";
  const can = approvalSources(session);
  const notMe = session.staffId ? { staffId: { not: session.staffId } } : {};

  const [staffLeave, studentLeave, refunds, admissions, plans, certs, concessions, tasks] = await Promise.all([
    can.staffLeave
      ? prisma.leaveRequest.findMany({ where: { schoolId, status: "PENDING", ...notMe }, include: { staff: { include: { user: { select: { role: true } } } }, leaveType: true }, orderBy: { createdAt: "asc" }, take: DECISION_LIMIT })
      : Promise.resolve([]),
    can.studentLeave
      ? prisma.studentLeaveRequest.findMany({
          where: { AND: [studentLeaveReviewScope(session), { status: "PENDING" }] },
          include: { student: { include: { class: true, section: true } } },
          orderBy: { createdAt: "asc" },
          take: DECISION_LIMIT,
        })
      : Promise.resolve([]),
    can.refund
      ? prisma.feeRefund.findMany({ where: { schoolId, status: "PENDING" }, include: { payment: { include: { student: { include: { class: true, section: true } } } } }, orderBy: { createdAt: "asc" }, take: DECISION_LIMIT })
      : Promise.resolve([]),
    can.admission
      ? prisma.admissionEnquiry.findMany({ where: { schoolId, stage: "APPLIED" }, include: { class: true }, orderBy: { updatedAt: "asc" }, take: DECISION_LIMIT })
      : Promise.resolve([]),
    can.lessonPlan
      ? prisma.lessonPlan.findMany({ where: { schoolId, status: "SUBMITTED", ...notMe }, include: { staff: true, section: { include: { class: true } }, subject: true }, orderBy: { submittedAt: "asc" }, take: DECISION_LIMIT })
      : Promise.resolve([]),
    can.certificate
      ? prisma.certificateRequest.findMany({ where: { schoolId, status: "PENDING" }, include: { student: { include: { class: true, section: true } } }, orderBy: { createdAt: "asc" }, take: DECISION_LIMIT })
      : Promise.resolve([]),
    can.concession
      ? prisma.concessionRequest.findMany({ where: { schoolId, status: "PENDING" }, include: { concession: true, student: { include: { class: true, section: true } } }, orderBy: { createdAt: "asc" }, take: DECISION_LIMIT })
      : Promise.resolve([]),
    prisma.task.findMany({ where: { schoolId, type: "APPROVAL", status: "PENDING", assignedToId: session.userId }, include: { createdBy: { select: { name: true, email: true } } }, orderBy: { createdAt: "asc" }, take: DECISION_LIMIT }),
  ]);

  const cls = (s: { class: { name: string }; section: { name: string } }) => `${s.class.name}-${s.section.name}`;
  const items: ApprovalItem[] = [
    ...staffLeave.map((r) => ({
      kind: "staffLeave" as const,
      id: r.id,
      title: `${r.staff.firstName} ${r.staff.lastName}`,
      subtitle: `${ROLE_LABELS[r.staff.user.role]} · ${r.leaveType.name}`,
      meta: `${dayRange(r.startDate, r.endDate)} · ${r.days} day${r.days === 1 ? "" : "s"}`,
      detail: r.reason,
      createdAt: r.createdAt.toISOString(),
      href: "/leave",
      approveLabel: "Approve",
      rejectLabel: "Reject",
      rejectNeedsNote: false,
    })),
    ...studentLeave.map((r) => ({
      kind: "studentLeave" as const,
      id: r.id,
      title: `${r.student.firstName} ${r.student.lastName}`,
      subtitle: cls(r.student),
      meta: `${dayRange(r.startDate, r.endDate)} · ${r.days} day${r.days === 1 ? "" : "s"}`,
      detail: r.reason,
      createdAt: r.createdAt.toISOString(),
      href: "/leave",
      approveLabel: "Approve",
      rejectLabel: "Reject",
      rejectNeedsNote: false,
    })),
    ...refunds.map((r) => ({
      kind: "refund" as const,
      id: r.id,
      title: `Refund ${inr(r.amount)} · ${r.payment.student.firstName} ${r.payment.student.lastName}`,
      subtitle: `${cls(r.payment.student)} · paid ${inr(r.payment.amount)} on ${longDay(r.payment.paymentDate)}`,
      meta: null,
      detail: r.reason,
      createdAt: r.createdAt.toISOString(),
      href: `/fees/students/${r.payment.studentId}`,
      approveLabel: "Mark refunded",
      rejectLabel: "Reject",
      rejectNeedsNote: false,
    })),
    ...admissions.map((e) => ({
      kind: "admission" as const,
      id: e.id,
      title: `${e.studentFirstName} ${e.studentLastName}`,
      subtitle: `Applied for ${e.class?.name ?? "a class"} · ${e.enquiryNumber}`,
      meta: e.previousSchool ? `From ${e.previousSchool}` : null,
      detail: e.notes,
      createdAt: e.updatedAt.toISOString(),
      href: `/admissions/${e.id}`,
      approveLabel: "Offer a seat",
      rejectLabel: "Decline",
      rejectNeedsNote: true,
    })),
    ...plans.map((p) => ({
      kind: "lessonPlan" as const,
      id: p.id,
      title: `${p.subject.name} · ${p.section.class.name}-${p.section.name}`,
      subtitle: `${p.staff.firstName} ${p.staff.lastName} · week of ${longDay(p.weekStart)}`,
      meta: null,
      detail: p.topics,
      createdAt: (p.submittedAt ?? p.updatedAt).toISOString(),
      href: `/lesson-plans/${p.id}`,
      approveLabel: "Approve",
      rejectLabel: "Ask for changes",
      rejectNeedsNote: true,
    })),
    ...certs.map((c) => ({
      kind: "certificate" as const,
      id: c.id,
      title: `${CERTIFICATE_LABELS[c.type]} · ${c.student.firstName} ${c.student.lastName}`,
      subtitle: `${cls(c.student)} · asked by ${c.requestedByName}`,
      meta: c.type === "TRANSFER" ? "Approving tells the family the TC is being prepared" : "Approving issues the certificate now",
      detail: `For: ${c.purpose}`,
      createdAt: c.createdAt.toISOString(),
      href: `/certificates?adm=${encodeURIComponent(c.student.admissionNumber)}`,
      approveLabel: c.type === "TRANSFER" ? "Approve" : "Issue",
      rejectLabel: "Decline",
      rejectNeedsNote: true,
    })),
    ...concessions.map((c) => ({
      kind: "concession" as const,
      id: c.id,
      title: `${c.concession.name} · ${c.student.firstName} ${c.student.lastName}`,
      subtitle: `${cls(c.student)} · asked by ${c.requestedByName}`,
      meta: c.concession.valueType === "PERCENTAGE" ? `${Number(c.concession.value)}% off unpaid fees` : `${inr(c.concession.value)} off the next fee due`,
      detail: c.reason,
      createdAt: c.createdAt.toISOString(),
      href: `/fees/students/${c.studentId}`,
      approveLabel: "Approve",
      rejectLabel: "Decline",
      rejectNeedsNote: true,
    })),
    ...tasks.map((t) => ({
      kind: "task" as const,
      id: t.id,
      title: t.title,
      subtitle: `From ${t.createdBy.name ?? t.createdBy.email}`,
      meta: t.dueDate ? `Due ${longDay(t.dueDate)}` : null,
      detail: t.description,
      createdAt: t.createdAt.toISOString(),
      href: `/tasks/${t.id}`,
      approveLabel: "Open",
      rejectLabel: "",
      rejectNeedsNote: false,
      linkOnly: true,
    })),
  ];
  return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * The sidebar badges for inbox roles: how many decisions are waiting, and
 * how many of them are leave (the Leave item keeps its own badge). One SQL
 * statement, so one pooled connection, instead of a query per source.
 */
export async function approvalBadgeCounts(session: SessionPayload): Promise<{ total: number; leave: number }> {
  if (!session.schoolId || !roleCan(session, "approvals.view")) return { total: 0, leave: 0 };
  const can = approvalSources(session);
  const s = session.schoolId;
  const zero = Prisma.sql`0`;
  const notMe = session.staffId ? Prisma.sql`AND "staffId" <> ${session.staffId}` : Prisma.empty;
  const staffLeave = can.staffLeave ? Prisma.sql`(SELECT count(*) FROM "LeaveRequest" WHERE "schoolId" = ${s} AND "status" = 'PENDING' ${notMe})` : zero;
  // Inbox roles review every student in the school (teachers, scoped to their own class, have no inbox).
  const studentLeave = can.studentLeave ? Prisma.sql`(SELECT count(*) FROM "StudentLeaveRequest" WHERE "schoolId" = ${s} AND "status" = 'PENDING')` : zero;
  const others: Prisma.Sql[] = [Prisma.sql`(SELECT count(*) FROM "Task" WHERE "schoolId" = ${s} AND "type" = 'APPROVAL' AND "status" = 'PENDING' AND "assignedToId" = ${session.userId})`];
  if (can.refund) others.push(Prisma.sql`(SELECT count(*) FROM "FeeRefund" WHERE "schoolId" = ${s} AND "status" = 'PENDING')`);
  if (can.admission) others.push(Prisma.sql`(SELECT count(*) FROM "AdmissionEnquiry" WHERE "schoolId" = ${s} AND "stage" = 'APPLIED')`);
  if (can.lessonPlan) others.push(Prisma.sql`(SELECT count(*) FROM "LessonPlan" WHERE "schoolId" = ${s} AND "status" = 'SUBMITTED' ${notMe})`);
  if (can.certificate) others.push(Prisma.sql`(SELECT count(*) FROM "CertificateRequest" WHERE "schoolId" = ${s} AND "status" = 'PENDING')`);
  if (can.concession) others.push(Prisma.sql`(SELECT count(*) FROM "ConcessionRequest" WHERE "schoolId" = ${s} AND "status" = 'PENDING')`);
  const rows = await prisma.$queryRaw<{ leave: number; other: number }[]>(
    Prisma.sql`SELECT (${staffLeave} + ${studentLeave})::int AS leave, (${Prisma.join(others, " + ")})::int AS other`
  );
  const leave = Number(rows[0]?.leave ?? 0);
  return { leave, total: leave + Number(rows[0]?.other ?? 0) };
}
