"use server";

import { Prisma, type CertificateType } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { personLabel, recordAudit } from "@/lib/audit";
import { formatSerial } from "@/lib/admissions";
import { CERTIFICATE_LABELS, serialPrefix, snapshotOf, type CertificateDetails } from "@/lib/certificates";
import { bonafideSchema, cancelCertificateSchema, characterSchema, transferSchema, type FormValues } from "@/lib/validations/certificates";
import { syncStudentLogins } from "@/lib/login-sync";
import type { ActionResult } from "./auth";

const blank = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

const SCHEMAS = { BONAFIDE: bonafideSchema, CHARACTER: characterSchema, TRANSFER: transferSchema } as const;

function revalidateCertificates(studentId?: string) {
  revalidatePath("/certificates");
  if (studentId) revalidatePath(`/students/${studentId}`);
}

export async function issueCertificate(type: CertificateType, values: FormValues): Promise<ActionResult & { certificateId?: string }> {
  const session = await assertPermission("certificates.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;
  const schema = SCHEMAS[type];
  if (!schema) return { error: "Unknown certificate type." };
  const parsed = schema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const data = parsed.data as Record<string, string>;

  const [student, school] = await Promise.all([
    prisma.student.findFirst({
      where: { schoolId, admissionNumber: { equals: data.admissionNumber.trim(), mode: "insensitive" } },
      include: { class: true, section: true, guardians: { include: { guardian: true }, orderBy: { isPrimary: "desc" } } },
    }),
    prisma.school.findUnique({ where: { id: schoolId }, select: { currentAcademicYear: { select: { name: true } } } }),
  ]);
  if (!student) return { error: `No student with admission number ${data.admissionNumber.trim()}.` };

  if (type === "TRANSFER") {
    const existing = await prisma.certificate.findFirst({ where: { schoolId, studentId: student.id, type: "TRANSFER", cancelledAt: null }, select: { serialNumber: true } });
    if (existing) return { error: `${personLabel(student)} already has transfer certificate ${existing.serialNumber}. Cancel it first to issue a new one.` };
  }

  const issuedOn = new Date(`${data.issuedOn}T00:00:00Z`);
  const snapshot = snapshotOf(student, school?.currentAcademicYear?.name ?? null);
  const details: CertificateDetails = {
    purpose: blank(data.purpose),
    conduct: blank(data.conduct),
    leavingDate: blank(data.leavingDate),
    reason: blank(data.reason),
    promotion: blank(data.promotion) as CertificateDetails["promotion"],
    feesPaidUpTo: blank(data.feesPaidUpTo),
    remarks: blank(data.remarks),
  };
  const markTransferred = type === "TRANSFER" && data.markTransferred !== "false" && student.status !== "TRANSFERRED";

  const prefix = serialPrefix(type, issuedOn.getUTCFullYear());
  for (let attempt = 0; attempt < 3; attempt++) {
    const taken = await prisma.certificate.count({ where: { schoolId, serialNumber: { startsWith: prefix } } });
    try {
      const cert = await prisma.$transaction(async (tx) => {
        const cert = await tx.certificate.create({
          data: {
            schoolId,
            studentId: student.id,
            type,
            serialNumber: formatSerial(prefix, taken + 1 + attempt),
            issuedOn,
            details: details as Prisma.InputJsonObject,
            snapshot: snapshot as Prisma.InputJsonObject,
            issuedById: session.userId,
          },
        });
        await recordAudit(session, { action: "CREATE", entityType: "Certificate", entityId: cert.id, entityLabel: `${cert.serialNumber} — ${snapshot.name}`, after: cert }, tx);
        if (markTransferred) {
          const updated = await tx.student.update({ where: { id: student.id }, data: { status: "TRANSFERRED" } });
          await recordAudit(
            session,
            { action: "UPDATE", entityType: "Student", entityId: student.id, entityLabel: `${snapshot.name} (${student.admissionNumber})`, before: student, after: updated, description: `Transfer certificate ${cert.serialNumber} issued` },
            tx
          );
        }
        return cert;
      });
      revalidateCertificates(student.id);
      if (markTransferred) {
        await syncStudentLogins([student.id]);
        revalidatePath("/students");
      }
      return { success: `${CERTIFICATE_LABELS[type]} ${cert.serialNumber} issued to ${snapshot.name}.`, certificateId: cert.id };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
      throw err;
    }
  }
  return { error: "Couldn't number the certificate. Please try again." };
}

export async function cancelCertificate(certificateId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("certificates.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = cancelCertificateSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const cert = await prisma.certificate.findFirst({ where: { id: certificateId, schoolId: session.schoolId } });
  if (!cert) return { error: "Certificate not found." };
  if (cert.cancelledAt) return { error: "This certificate is already cancelled." };

  await prisma.$transaction(async (tx) => {
    const updated = await tx.certificate.update({ where: { id: cert.id }, data: { cancelledAt: new Date(), cancelReason: parsed.data.reason } });
    await recordAudit(session, { action: "UPDATE", entityType: "Certificate", entityId: cert.id, entityLabel: cert.serialNumber, before: cert, after: updated, description: `Cancelled: ${parsed.data.reason}` }, tx);
  });
  revalidateCertificates(cert.studentId);
  return {
    success:
      cert.type === "TRANSFER"
        ? `${cert.serialNumber} cancelled. If the student is staying, set their status back to Active on their profile.`
        : `${cert.serialNumber} cancelled.`,
  };
}
