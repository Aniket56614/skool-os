"use server";

import type { ConductKind, ConductSeverity } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import type { SessionPayload } from "@/lib/auth/session";
import { personLabel, recordAudit } from "@/lib/audit";
import { roleCan } from "@/lib/rbac";
import { guardianUserIdsForStudents, notifyUsers } from "@/lib/notifications";
import { conductScope } from "@/lib/conduct-access";
import { ALL_CATEGORY_LABELS, CONDUCT_CATEGORIES, defaultPoints } from "@/lib/conduct";
import { parseDay } from "@/lib/school-day";
import { conductSchema, resolveConductSchema } from "@/lib/validations/conduct";
import type { ActionResult } from "./auth";

type FormValues = Record<string, string>;
const blank = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

function revalidateConduct(studentId?: string) {
  revalidatePath("/conduct");
  if (studentId) revalidatePath(`/students/${studentId}`);
}

async function resolveStudent(session: SessionPayload, values: { studentId?: string; admissionNumber?: string }) {
  const schoolId = session.schoolId ?? "";
  const student = values.studentId
    ? await prisma.student.findFirst({ where: { id: values.studentId, schoolId } })
    : values.admissionNumber
      ? await prisma.student.findFirst({ where: { schoolId, admissionNumber: { equals: values.admissionNumber.trim(), mode: "insensitive" } } })
      : null;
  if (!student) return { error: values.admissionNumber ? `No student with admission number ${values.admissionNumber.trim()}.` : "Pick the student." } as const;
  if (!roleCan(session, "conduct.manage")) {
    const scope = await conductScope(session);
    if (!scope?.sectionIds?.includes(student.sectionId)) return { error: "You can only log entries for students you teach." } as const;
  }
  return { student } as const;
}

/** Leadership plus the class teacher: who hears about a serious concern straight away. */
async function seriousConcernRecipients(schoolId: string, sectionId: string) {
  const [leaders, section] = await Promise.all([
    prisma.user.findMany({ where: { schoolId, isActive: true, role: { in: ["PRINCIPAL", "VICE_PRINCIPAL", "ACADEMIC_COORDINATOR"] } }, select: { id: true } }),
    prisma.section.findUnique({ where: { id: sectionId }, select: { classTeacher: { select: { userId: true } } } }),
  ]);
  return [...leaders.map((u) => u.id), ...(section?.classTeacher ? [section.classTeacher.userId] : [])];
}

function recordData(kind: ConductKind, d: ReturnType<typeof conductSchema.parse>, canManage: boolean) {
  const severity: ConductSeverity = kind === "MERIT" ? "LOW" : (d.severity ?? "LOW");
  const occurredOn = parseDay(d.occurredOn);
  const followUpOn = d.followUpOn ? parseDay(d.followUpOn) : null;
  if (!occurredOn) return { error: "Enter a real date." } as const;
  if (d.followUpOn && !followUpOn) return { error: "Enter a real follow-up date." } as const;
  if (!CONDUCT_CATEGORIES[kind].some((c) => c.value === d.category)) return { error: "Pick a category from the list." } as const;
  // Only leadership can hide an entry from teachers; a confidential note is never shown to parents.
  const confidential = canManage && d.confidential === "true";
  return {
    data: {
      kind,
      category: d.category,
      severity,
      occurredOn,
      title: d.title,
      description: blank(d.description),
      actionTaken: blank(d.actionTaken),
      followUpOn,
      confidential,
      shareWithParent: !confidential && d.shareWithParent === "true",
      points: defaultPoints(kind, severity),
    },
  } as const;
}

export async function createConductRecord(kind: ConductKind, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("conduct.record");
  if (!session.schoolId) return { error: "No school context." };
  // The kind comes from which button was used (Merit / Log concern), not from the form.
  const parsed = conductSchema.safeParse({ ...values, kind });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const found = await resolveStudent(session, parsed.data);
  if ("error" in found) return { error: found.error };
  const { student } = found;
  const built = recordData(kind, parsed.data, roleCan(session, "conduct.manage"));
  if ("error" in built) return { error: built.error };

  const record = await prisma.$transaction(async (tx) => {
    const record = await tx.conductRecord.create({
      data: {
        ...built.data,
        schoolId: session.schoolId!,
        studentId: student.id,
        // Merits need no follow-up, so they're closed from the start.
        status: kind === "MERIT" ? "RESOLVED" : "OPEN",
        resolvedAt: kind === "MERIT" ? new Date() : null,
        reportedById: session.userId,
        reportedByName: session.name || session.email,
      },
    });
    await recordAudit(session, { action: "CREATE", entityType: "ConductRecord", entityId: record.id, entityLabel: `${personLabel(student)}: ${record.title}`, after: record }, tx);
    return record;
  });

  if (kind === "CONCERN" && record.severity === "HIGH") {
    await notifyUsers({
      schoolId: session.schoolId,
      category: "ALERT",
      title: `Serious concern: ${personLabel(student)}`,
      body: `${ALL_CATEGORY_LABELS[record.category] ?? record.category} · ${record.title}`,
      userIds: (await seriousConcernRecipients(session.schoolId, student.sectionId)).filter((id) => id !== session.userId),
      relatedEntityType: "ConductRecord",
      relatedEntityId: record.id,
      createdById: session.userId,
    });
  }
  if (record.shareWithParent) {
    await notifyUsers({
      schoolId: session.schoolId,
      category: "GENERAL",
      title: kind === "MERIT" ? `Well done, ${student.firstName}!` : `A note from school about ${student.firstName}`,
      body: record.title,
      userIds: await guardianUserIdsForStudents([student.id]),
      familyOfStudentIds: [student.id],
      relatedEntityType: "ConductRecord",
      relatedEntityId: record.id,
      createdById: session.userId,
    });
  }
  revalidateConduct(student.id);
  return { success: kind === "MERIT" ? `Merit recorded for ${personLabel(student)}.` : `Concern logged for ${personLabel(student)}.` };
}

async function editable(session: SessionPayload, recordId: string) {
  const record = await prisma.conductRecord.findFirst({ where: { id: recordId, schoolId: session.schoolId ?? "" }, include: { student: true } });
  if (!record) return null;
  if (!roleCan(session, "conduct.manage") && record.reportedById !== session.userId) return null;
  return record;
}

export async function updateConductRecord(recordId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("conduct.record");
  const record = await editable(session, recordId);
  if (!record) return { error: "You can only edit entries you wrote." };
  const parsed = conductSchema.safeParse({ ...values, kind: record.kind });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const built = recordData(record.kind, parsed.data, roleCan(session, "conduct.manage"));
  if ("error" in built) return { error: built.error };

  await prisma.$transaction(async (tx) => {
    const updated = await tx.conductRecord.update({ where: { id: record.id }, data: built.data });
    await recordAudit(session, { action: "UPDATE", entityType: "ConductRecord", entityId: record.id, entityLabel: `${personLabel(record.student)}: ${updated.title}`, before: record, after: updated }, tx);
  });
  revalidateConduct(record.studentId);
  return { success: "Entry updated." };
}

export async function resolveConductRecord(recordId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("conduct.record");
  const record = await editable(session, recordId);
  if (!record) return { error: "You can only close entries you wrote." };
  const parsed = resolveConductSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  await prisma.$transaction(async (tx) => {
    const updated = await tx.conductRecord.update({ where: { id: record.id }, data: { status: "RESOLVED", resolvedAt: new Date(), resolutionNote: parsed.data.resolutionNote } });
    await recordAudit(session, { action: "UPDATE", entityType: "ConductRecord", entityId: record.id, entityLabel: `${personLabel(record.student)}: ${record.title}`, before: record, after: updated, description: "Resolved" }, tx);
  });
  revalidateConduct(record.studentId);
  return { success: "Marked as resolved." };
}

export async function reopenConductRecord(recordId: string): Promise<ActionResult> {
  const session = await assertPermission("conduct.record");
  const record = await editable(session, recordId);
  if (!record) return { error: "You can only reopen entries you wrote." };
  await prisma.$transaction(async (tx) => {
    const updated = await tx.conductRecord.update({ where: { id: record.id }, data: { status: "OPEN", resolvedAt: null } });
    await recordAudit(session, { action: "UPDATE", entityType: "ConductRecord", entityId: record.id, entityLabel: `${personLabel(record.student)}: ${record.title}`, before: record, after: updated, description: "Reopened" }, tx);
  });
  revalidateConduct(record.studentId);
  return { success: "Reopened." };
}

export async function deleteConductRecord(recordId: string): Promise<ActionResult> {
  const session = await assertPermission("conduct.record");
  const record = await editable(session, recordId);
  if (!record) return { error: "You can only delete entries you wrote." };
  await prisma.$transaction(async (tx) => {
    await tx.conductRecord.delete({ where: { id: record.id } });
    await recordAudit(session, { action: "DELETE", entityType: "ConductRecord", entityId: record.id, entityLabel: `${personLabel(record.student)}: ${record.title}`, before: record }, tx);
  });
  revalidateConduct(record.studentId);
  return { success: "Entry deleted." };
}
