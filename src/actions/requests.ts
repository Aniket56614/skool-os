"use server";

import type { CertificateType } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import type { SessionPayload } from "@/lib/auth/session";
import { personLabel, recordAudit } from "@/lib/audit";
import { notifyUsers } from "@/lib/notifications";
import { CERTIFICATE_LABELS } from "@/lib/certificates";
import { dayKey, schoolToday } from "@/lib/school-day";
import { grantConcession } from "./fees";
import { issueCertificate } from "./certificates";
import type { ActionResult } from "./auth";

type FormValues = Record<string, string>;

const certificateRequestSchema = z.object({
  studentId: z.string({ message: "Pick your child" }).min(1, "Pick your child"),
  type: z.enum(["BONAFIDE", "CHARACTER", "TRANSFER"], { message: "Pick the certificate" }),
  purpose: z.string({ message: "Say what it's for" }).trim().min(3, "Say what it's for").max(200),
});

const concessionRequestSchema = z.object({
  studentId: z.string({ message: "Pick your child" }).min(1, "Pick your child"),
  concessionId: z.string({ message: "Pick the concession" }).min(1, "Pick the concession"),
  reason: z.string({ message: "Tell the school why" }).trim().min(10, "Tell the school a little more about why").max(1000),
});

function revalidateRequests() {
  revalidatePath("/requests");
  revalidatePath("/approvals");
}

async function ownChild(session: SessionPayload, studentId: string) {
  return prisma.student.findFirst({
    where: { id: studentId, schoolId: session.schoolId ?? "", status: "ACTIVE", guardians: { some: { guardian: { userId: session.userId } } } },
  });
}

async function usersWithRoles(schoolId: string, roles: SessionPayload["role"][]) {
  return (await prisma.user.findMany({ where: { schoolId, isActive: true, role: { in: roles } }, select: { id: true } })).map((u) => u.id);
}

export async function raiseCertificateRequest(values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("requests.raise");
  const parsed = certificateRequestSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const student = await ownChild(session, d.studentId);
  if (!student) return { error: "Pick one of your children." };
  const pending = await prisma.certificateRequest.findFirst({ where: { studentId: student.id, type: d.type, status: "PENDING" } });
  if (pending) return { error: `You already have a ${CERTIFICATE_LABELS[d.type].toLowerCase()} request waiting for ${student.firstName}.` };

  const request = await prisma.$transaction(async (tx) => {
    const row = await tx.certificateRequest.create({
      data: { schoolId: student.schoolId, studentId: student.id, type: d.type, purpose: d.purpose, requestedById: session.userId, requestedByName: session.name || session.email },
    });
    await recordAudit(session, { action: "CREATE", entityType: "CertificateRequest", entityId: row.id, entityLabel: `${CERTIFICATE_LABELS[d.type]} · ${personLabel(student)}`, after: row }, tx);
    return row;
  });
  await notifyUsers({
    schoolId: student.schoolId,
    category: "GENERAL",
    title: `Certificate requested: ${personLabel(student)}`,
    body: `${CERTIFICATE_LABELS[d.type]} for "${d.purpose}"`,
    userIds: await usersWithRoles(student.schoolId, ["SCHOOL_ADMIN", "PRINCIPAL"]),
    relatedEntityType: "Approvals",
    relatedEntityId: request.id,
    createdById: session.userId,
  });
  revalidateRequests();
  return { success: "Request sent. You'll be notified when the office has decided." };
}

export async function raiseConcessionRequest(values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("requests.raise");
  const parsed = concessionRequestSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const student = await ownChild(session, d.studentId);
  if (!student) return { error: "Pick one of your children." };
  const concession = await prisma.feeConcession.findFirst({ where: { id: d.concessionId, schoolId: student.schoolId, isActive: true } });
  if (!concession) return { error: "That concession isn't offered." };
  const pending = await prisma.concessionRequest.findFirst({ where: { studentId: student.id, concessionId: concession.id, status: "PENDING" } });
  if (pending) return { error: `You've already asked for ${concession.name} for ${student.firstName}.` };

  const request = await prisma.$transaction(async (tx) => {
    const row = await tx.concessionRequest.create({
      data: { schoolId: student.schoolId, studentId: student.id, concessionId: concession.id, reason: d.reason, requestedById: session.userId, requestedByName: session.name || session.email },
    });
    await recordAudit(session, { action: "CREATE", entityType: "ConcessionRequest", entityId: row.id, entityLabel: `${concession.name} · ${personLabel(student)}`, after: row }, tx);
    return row;
  });
  await notifyUsers({
    schoolId: student.schoolId,
    category: "FEES",
    title: `Concession requested: ${personLabel(student)}`,
    body: `${concession.name}: ${d.reason.slice(0, 140)}`,
    userIds: await usersWithRoles(student.schoolId, ["PRINCIPAL", "SCHOOL_ADMIN"]),
    relatedEntityType: "Approvals",
    relatedEntityId: request.id,
    createdById: session.userId,
  });
  revalidateRequests();
  return { success: "Request sent to the school. You'll be notified of the decision." };
}

export async function withdrawRequest(kind: "certificate" | "concession", requestId: string): Promise<ActionResult> {
  const session = await assertPermission("requests.raise");
  const where = { id: requestId, schoolId: session.schoolId ?? "", requestedById: session.userId, status: "PENDING" as const };
  const row = kind === "certificate" ? await prisma.certificateRequest.findFirst({ where }) : await prisma.concessionRequest.findFirst({ where });
  if (!row) return { error: "Request not found, or it has already been decided." };
  await prisma.$transaction(async (tx) => {
    if (kind === "certificate") await tx.certificateRequest.delete({ where: { id: row.id } });
    else await tx.concessionRequest.delete({ where: { id: row.id } });
    await recordAudit(session, { action: "DELETE", entityType: kind === "certificate" ? "CertificateRequest" : "ConcessionRequest", entityId: row.id, before: row, description: "Withdrawn by the family" }, tx);
  });
  revalidateRequests();
  return { success: "Request withdrawn." };
}

async function tellFamily(schoolId: string, userId: string, title: string, body: string, entity: "CertificateRequest" | "ConcessionRequest", id: string, actorId: string) {
  await notifyUsers({ schoolId, category: "GENERAL", title, body, userIds: [userId], relatedEntityType: entity, relatedEntityId: id, createdById: actorId });
}

/**
 * Approving a bonafide or character request issues the certificate straight
 * away (purpose from the request; conduct "Good"). A transfer certificate
 * needs leaving details and fee clearance, so approving it only tells the
 * family the office is preparing it; the TC itself is issued from Certificates.
 */
export async function decideCertificateRequest(requestId: string, decision: "approve" | "reject", comment: string): Promise<ActionResult & { certificateId?: string }> {
  const session = await assertPermission("certificates.manage");
  const request = await prisma.certificateRequest.findFirst({ where: { id: requestId, schoolId: session.schoolId ?? "" }, include: { student: true } });
  if (!request) return { error: "Request not found." };
  if (request.status !== "PENDING") return { error: "This request has already been decided." };
  const note = comment.trim() || null;
  if (decision === "reject" && !note) return { error: "Tell the family why, so they know what to do next." };

  let certificateId: string | undefined;
  if (decision === "approve" && request.type !== "TRANSFER") {
    const issued = await issueCertificate(request.type as Exclude<CertificateType, "TRANSFER">, {
      admissionNumber: request.student.admissionNumber,
      issuedOn: dayKey(schoolToday()),
      purpose: request.purpose,
      conduct: "Good",
      remarks: note ?? "",
    });
    if (issued.error) return { error: issued.error };
    certificateId = issued.certificateId;
  }

  await prisma.$transaction(async (tx) => {
    const updated = await tx.certificateRequest.update({
      where: { id: request.id },
      data: { status: decision === "approve" ? "APPROVED" : "REJECTED", reviewedById: session.userId, reviewedAt: new Date(), reviewComment: note, certificateId: certificateId ?? null },
    });
    await recordAudit(session, { action: "UPDATE", entityType: "CertificateRequest", entityId: request.id, entityLabel: `${CERTIFICATE_LABELS[request.type]} · ${personLabel(request.student)}`, before: request, after: updated }, tx);
  });
  const label = CERTIFICATE_LABELS[request.type];
  await tellFamily(
    request.schoolId,
    request.requestedById,
    decision === "approve" ? `${label} approved` : `${label} request declined`,
    decision === "approve"
      ? request.type === "TRANSFER"
        ? `The office is preparing ${request.student.firstName}'s transfer certificate.${note ? ` ${note}` : ""}`
        : `${request.student.firstName}'s certificate is ready to collect from the office.`
      : note!,
    "CertificateRequest",
    request.id,
    session.userId
  );
  revalidateRequests();
  revalidatePath("/certificates");
  return {
    success: decision === "reject" ? "Request declined." : request.type === "TRANSFER" ? "Approved. Issue the TC from Certificates when it's ready." : `${label} issued.`,
    certificateId,
  };
}

/**
 * Approving a concession grants it on the child's unpaid fees for the current
 * year: a percentage concession on every unpaid item, a fixed one on the next
 * item due (so a flat ₹ amount isn't multiplied across instalments).
 */
export async function decideConcessionRequest(requestId: string, decision: "approve" | "reject", comment: string): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  const schoolId = session.schoolId ?? "";
  const request = await prisma.concessionRequest.findFirst({ where: { id: requestId, schoolId }, include: { student: true, concession: true } });
  if (!request) return { error: "Request not found." };
  if (request.status !== "PENDING") return { error: "This request has already been decided." };
  const note = comment.trim() || null;
  if (decision === "reject" && !note) return { error: "Tell the family why, so they know what to do next." };

  let applied = 0;
  if (decision === "approve") {
    const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { currentAcademicYearId: true } });
    const items = await prisma.studentFeeItem.findMany({
      where: { schoolId, studentId: request.studentId, status: { in: ["PENDING", "PARTIAL", "OVERDUE"] }, ...(school?.currentAcademicYearId ? { academicYearId: school.currentAcademicYearId } : {}) },
      orderBy: { dueDate: "asc" },
    });
    if (items.length === 0) return { error: `${request.student.firstName} has no unpaid fees to apply it to. Reject the request, or add the fees first.` };
    const targets = request.concession.valueType === "PERCENTAGE" ? items : items.slice(0, 1);
    for (const item of targets) {
      const r = await grantConcession({ feeItemId: item.id, concessionId: request.concessionId, remarks: `Request from ${request.requestedByName}${note ? `: ${note}` : ""}`.slice(0, 300) });
      if (!r.error) applied++;
    }
    if (applied === 0) return { error: "The concession is already on every unpaid fee item." };
  }

  await prisma.$transaction(async (tx) => {
    const updated = await tx.concessionRequest.update({
      where: { id: request.id },
      data: { status: decision === "approve" ? "APPROVED" : "REJECTED", reviewedById: session.userId, reviewedAt: new Date(), reviewComment: note },
    });
    await recordAudit(session, { action: "UPDATE", entityType: "ConcessionRequest", entityId: request.id, entityLabel: `${request.concession.name} · ${personLabel(request.student)}`, before: request, after: updated }, tx);
  });
  await tellFamily(
    request.schoolId,
    request.requestedById,
    decision === "approve" ? `${request.concession.name} approved` : `${request.concession.name} request declined`,
    decision === "approve" ? `It has been applied to ${request.student.firstName}'s fees. The new amount shows on the Fees page.` : note!,
    "ConcessionRequest",
    request.id,
    session.userId
  );
  revalidateRequests();
  revalidatePath(`/fees/students/${request.studentId}`);
  return { success: decision === "approve" ? `Concession applied to ${applied} fee item${applied === 1 ? "" : "s"}.` : "Request declined." };
}
