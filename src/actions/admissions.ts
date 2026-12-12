"use server";

import { Prisma, type AdmissionStage } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { checkCapacity } from "@/lib/school-limits";
import { assertPermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { personLabel, recordAudit } from "@/lib/audit";
import { formatSerial, isOpenStage, splitName, STAGE_LABELS } from "@/lib/admissions";
import { admitSchema, enquirySchema, noteSchema, stageSchema, type FormValues } from "@/lib/validations/admissions";
import { grantParentLogin } from "@/lib/portal-access";
import type { ActionResult } from "./auth";

const blank = (v: string | undefined) => (v && v.trim() ? v.trim() : null);
const day = (v: string | undefined) => (v && v.trim() ? new Date(`${v.trim()}T00:00:00Z`) : null);
const firstIssue = (e: { issues: { message: string }[] }) => e.issues[0]?.message ?? "Invalid input.";

function revalidateAdmissions(id?: string) {
  revalidatePath("/admissions");
  if (id) revalidatePath(`/admissions/${id}`);
}

const enquiryLabel = (e: { studentFirstName: string; studentLastName: string; enquiryNumber: string }) =>
  `${`${e.studentFirstName} ${e.studentLastName}`.trim()} (${e.enquiryNumber})`;

async function resolveClass(schoolId: string, classId: string | undefined) {
  const id = blank(classId);
  if (!id) return { classId: null as string | null };
  const found = await prisma.schoolClass.findFirst({ where: { id, schoolId }, select: { id: true } });
  return found ? { classId: found.id as string | null } : { error: "Selected class was not found." };
}

function enquiryData(d: ReturnType<typeof enquirySchema.parse>, classId: string | null) {
  return {
    studentFirstName: d.studentFirstName,
    studentLastName: d.studentLastName?.trim() ?? "",
    dob: day(d.dob),
    gender: d.gender ? d.gender : null,
    classId,
    previousSchool: blank(d.previousSchool),
    guardianName: d.guardianName,
    guardianRelation: blank(d.guardianRelation),
    guardianPhone: d.guardianPhone,
    guardianEmail: blank(d.guardianEmail),
    address: blank(d.address),
    source: d.source,
    followUpOn: day(d.followUpOn),
    notes: blank(d.notes),
  };
}

async function loadEnquiry(enquiryId: string) {
  const session = await assertPermission("admissions.manage");
  if (!session.schoolId) return { error: "No school context." } as const;
  const enquiry = await prisma.admissionEnquiry.findFirst({ where: { id: enquiryId, schoolId: session.schoolId } });
  if (!enquiry) return { error: "Enquiry not found." } as const;
  return { session, schoolId: session.schoolId, enquiry };
}

// ---------------------------------------------------------------------------
// Enquiries
// ---------------------------------------------------------------------------

export async function createEnquiry(values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("admissions.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;
  const parsed = enquirySchema.safeParse(values);
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const cls = await resolveClass(schoolId, parsed.data.classId);
  if ("error" in cls) return { error: cls.error };

  const prefix = `ENQ-${new Date().getFullYear()}-`;
  // Numbered by count; a clash with a number taken a moment ago just moves to the next one.
  for (let attempt = 0; attempt < 3; attempt++) {
    const taken = await prisma.admissionEnquiry.count({ where: { schoolId, enquiryNumber: { startsWith: prefix } } });
    try {
      const enquiry = await prisma.$transaction(async (tx) => {
        const created = await tx.admissionEnquiry.create({
          data: { schoolId, enquiryNumber: formatSerial(prefix, taken + 1 + attempt), createdById: session.userId, ...enquiryData(parsed.data, cls.classId) },
        });
        await recordAudit(session, { action: "CREATE", entityType: "AdmissionEnquiry", entityId: created.id, entityLabel: enquiryLabel(created), after: created }, tx);
        return created;
      });
      revalidateAdmissions();
      return { success: `Enquiry ${enquiry.enquiryNumber} saved.` };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
      throw err;
    }
  }
  return { error: "Couldn't number the enquiry. Please try again." };
}

export async function updateEnquiry(enquiryId: string, values: FormValues): Promise<ActionResult> {
  const ctx = await loadEnquiry(enquiryId);
  if ("error" in ctx) return { error: ctx.error };
  const parsed = enquirySchema.safeParse(values);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const cls = await resolveClass(ctx.schoolId, parsed.data.classId);
  if ("error" in cls) return { error: cls.error };

  const updated = await prisma.admissionEnquiry.update({ where: { id: ctx.enquiry.id }, data: enquiryData(parsed.data, cls.classId) });
  await recordAudit(ctx.session, { action: "UPDATE", entityType: "AdmissionEnquiry", entityId: updated.id, entityLabel: enquiryLabel(updated), before: ctx.enquiry, after: updated });
  revalidateAdmissions(updated.id);
  return { success: "Enquiry updated." };
}

export async function setEnquiryStage(enquiryId: string, values: FormValues): Promise<ActionResult> {
  const ctx = await loadEnquiry(enquiryId);
  if ("error" in ctx) return { error: ctx.error };
  if (ctx.enquiry.stage === "ADMITTED") return { error: "This family has already been admitted." };
  const parsed = stageSchema.safeParse(values);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { stage, lostReason, followUpOn } = parsed.data;

  const lost = stage === "LOST";
  const data = {
    stage: stage as AdmissionStage,
    lostReason: lost ? blank(lostReason) : null,
    // A closed enquiry needs no follow-up.
    followUpOn: lost ? null : (day(followUpOn) ?? ctx.enquiry.followUpOn),
  };
  const line = stage === ctx.enquiry.stage ? null : `Moved from ${STAGE_LABELS[ctx.enquiry.stage]} to ${STAGE_LABELS[stage]}${lost && lostReason ? `: ${lostReason.trim()}` : ""}`;

  await prisma.$transaction(async (tx) => {
    const updated = await tx.admissionEnquiry.update({ where: { id: ctx.enquiry.id }, data });
    if (line) await tx.admissionActivity.create({ data: { enquiryId: ctx.enquiry.id, kind: "STAGE", body: line, authorId: ctx.session.userId, authorName: ctx.session.name } });
    await recordAudit(ctx.session, { action: "UPDATE", entityType: "AdmissionEnquiry", entityId: updated.id, entityLabel: enquiryLabel(updated), before: ctx.enquiry, after: updated }, tx);
  });
  revalidateAdmissions(ctx.enquiry.id);
  return { success: line ? `Moved to ${STAGE_LABELS[stage]}.` : "Saved." };
}

export async function addEnquiryNote(enquiryId: string, values: FormValues): Promise<ActionResult> {
  const ctx = await loadEnquiry(enquiryId);
  if ("error" in ctx) return { error: ctx.error };
  const parsed = noteSchema.safeParse(values);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const followUpOn = day(parsed.data.followUpOn);

  await prisma.$transaction(async (tx) => {
    const note = await tx.admissionActivity.create({
      data: { enquiryId: ctx.enquiry.id, kind: "NOTE", body: parsed.data.body, authorId: ctx.session.userId, authorName: ctx.session.name },
    });
    if (followUpOn && isOpenStage(ctx.enquiry.stage)) {
      await tx.admissionEnquiry.update({ where: { id: ctx.enquiry.id }, data: { followUpOn } });
    }
    await recordAudit(
      ctx.session,
      { action: "CREATE", entityType: "AdmissionActivity", entityId: note.id, entityLabel: enquiryLabel(ctx.enquiry), after: note, description: followUpOn ? `Next follow-up set` : null },
      tx
    );
  });
  revalidateAdmissions(ctx.enquiry.id);
  return { success: "Follow-up noted." };
}

export async function deleteEnquiry(enquiryId: string): Promise<ActionResult> {
  const ctx = await loadEnquiry(enquiryId);
  if ("error" in ctx) return { error: ctx.error };
  if (ctx.enquiry.studentId) return { error: "This enquiry became a student record, so it is kept for history." };

  await prisma.$transaction(async (tx) => {
    await tx.admissionEnquiry.delete({ where: { id: ctx.enquiry.id } });
    await recordAudit(ctx.session, { action: "DELETE", entityType: "AdmissionEnquiry", entityId: ctx.enquiry.id, entityLabel: enquiryLabel(ctx.enquiry), before: ctx.enquiry }, tx);
  });
  revalidateAdmissions();
  return { success: "Enquiry deleted." };
}

// ---------------------------------------------------------------------------
// Admit: turn the enquiry into a student with their parent attached
// ---------------------------------------------------------------------------

export async function admitEnquiry(enquiryId: string, values: FormValues): Promise<ActionResult & { studentId?: string }> {
  const ctx = await loadEnquiry(enquiryId);
  if ("error" in ctx) return { error: ctx.error };
  if (!roleCan(ctx.session, "students.manage")) return { error: "You do not have permission to add students." };
  const { enquiry, schoolId, session } = ctx;
  if (enquiry.studentId || enquiry.stage === "ADMITTED") return { error: "This family has already been admitted." };
  const parsed = admitSchema.safeParse(values);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const d = parsed.data;

  const [section, taken] = await Promise.all([
    prisma.section.findFirst({ where: { id: d.sectionId, schoolId }, select: { id: true, classId: true } }),
    prisma.student.findUnique({ where: { schoolId_admissionNumber: { schoolId, admissionNumber: d.admissionNumber } }, select: { id: true } }),
  ]);
  if (!section) return { error: "Selected section was not found." };
  if (taken) return { error: "This admission number is already in use." };
  const overLimit = await checkCapacity(schoolId, "students");
  if (overLimit) return { error: overLimit };

  const parent = splitName(enquiry.guardianName);
  const student = await prisma.$transaction(async (tx) => {
    const student = await tx.student.create({
      data: {
        schoolId,
        admissionNumber: d.admissionNumber,
        firstName: enquiry.studentFirstName,
        lastName: enquiry.studentLastName,
        dob: new Date(`${d.dob}T00:00:00Z`),
        gender: d.gender,
        classId: section.classId,
        sectionId: section.id,
        rollNumber: blank(d.rollNumber),
        admissionDate: new Date(`${d.admissionDate}T00:00:00Z`),
        address: enquiry.address,
        emergencyContactName: enquiry.guardianName,
        emergencyContactPhone: enquiry.guardianPhone,
      },
    });
    const guardian = await tx.guardian.create({
      data: {
        schoolId,
        firstName: parent.firstName,
        lastName: parent.lastName,
        relation: enquiry.guardianRelation ?? "Guardian",
        phone: enquiry.guardianPhone,
        email: enquiry.guardianEmail,
        address: enquiry.address,
      },
    });
    await tx.studentGuardian.create({ data: { studentId: student.id, guardianId: guardian.id, isPrimary: true } });
    const updated = await tx.admissionEnquiry.update({
      where: { id: enquiry.id },
      data: { stage: "ADMITTED", studentId: student.id, followUpOn: null, lostReason: null },
    });
    await tx.admissionActivity.create({
      data: { enquiryId: enquiry.id, kind: "STAGE", body: `Admitted as ${d.admissionNumber}`, authorId: session.userId, authorName: session.name },
    });
    await recordAudit(
      session,
      {
        action: "CREATE",
        entityType: "Student",
        entityId: student.id,
        entityLabel: `${personLabel(student)} (${student.admissionNumber})`,
        after: student,
        description: `Admitted from enquiry ${enquiry.enquiryNumber}. Guardian: ${enquiry.guardianName}`,
      },
      tx
    );
    await recordAudit(session, { action: "UPDATE", entityType: "AdmissionEnquiry", entityId: enquiry.id, entityLabel: enquiryLabel(enquiry), before: enquiry, after: updated }, tx);
    return student;
  });

  let loginNote = "";
  if (enquiry.guardianEmail && values.parentLogin?.split(",").includes("yes")) {
    const outcome = await grantParentLogin(session, schoolId, enquiry.guardianEmail);
    loginNote =
      outcome.kind === "error"
        ? ` Parent login not created: ${outcome.error}`
        : outcome.kind === "linked"
          ? ` Added to the parent's existing login (${outcome.email}).`
          : outcome.login.emailSent
            ? ` Parent login emailed to ${outcome.login.email}.`
            : ` Parent login created, but the email to ${outcome.login.email} failed. Use "Resend login" on the student's profile.`;
  }

  revalidateAdmissions(enquiry.id);
  revalidatePath("/students");
  return { success: `${personLabel(student)} admitted.${loginNote}`, studentId: student.id };
}
