"use server";

import { createHmac, timingSafeEqual } from "node:crypto";
import { revalidatePath } from "next/cache";
import { addDays } from "date-fns";
import { z } from "zod";
import type { Prisma, School } from "@prisma/client";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import type { SessionPayload } from "@/lib/auth/session";
import { recordAudit } from "@/lib/audit";
import { recordPlanChange } from "@/lib/plan-events";
import { GATED_MODULES, PLAN_LABELS, planIncludes } from "@/lib/plans";
import { optionalEmailSchema, optionalIndianPhoneSchema } from "@/lib/validations/common";
import { uploadedFileUrl } from "@/lib/validations/upload-url";
import { roleCan } from "@/lib/rbac";
import { isEarlyAccessKey } from "@/lib/early-access";
import {
  UNDO_MINUTES,
  applyBulkUpdate,
  applyUndo,
  bulkDescription,
  bulkResultMessage,
  bulkSchema,
  idsSchema,
  isPlanAffecting,
  readUndo,
  tagSchema,
  type BulkSchoolAction,
} from "@/lib/school-bulk";
import { BULK_APPROVAL_THRESHOLD, requestApproval, secondOwnerAvailable } from "@/lib/platform-approvals";

type Result = { error?: string; success?: string };

function revalidateSchool(schoolId?: string) {
  revalidatePath("/platform/schools");
  if (schoolId) revalidatePath(`/platform/schools/${schoolId}`);
}

const actorName = (session: SessionPayload) => session.name || session.email;

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------

const noteSchema = z.string().trim().min(2, "Write a note").max(4000);

const remindSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date")
  .refine((v) => v >= new Date(Date.now() - 86_400_000).toISOString().slice(0, 10), "Pick today or a later day");
/** A follow-up date is stored at UTC midnight, like every other @db.Date column. */
const remindDate = (d: string) => new Date(`${d}T00:00:00.000Z`);

export async function addSchoolNote(schoolId: string, body: string, remindOn?: string | null): Promise<Result> {
  const session = await assertPermission("platform.manageSchools");
  const parsed = noteSchema.safeParse(body);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const remind = remindOn ? remindSchema.safeParse(remindOn) : null;
  if (remind && !remind.success) return { error: remind.error.issues[0]?.message };
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { id: true } });
  if (!school) return { error: "School not found." };

  const note = await prisma.schoolNote.create({
    data: { schoolId, body: parsed.data, authorId: session.userId, authorName: actorName(session), remindOn: remind ? remindDate(remind.data) : null },
  });
  await recordAudit(session, { action: "CREATE", entityType: "SchoolNote", entityId: note.id, entityLabel: "Platform note", after: note, schoolId });
  revalidateSchool(schoolId);
  revalidatePath("/dashboard");
  return { success: remind ? "Note added. You'll be reminded on that day." : "Note added." };
}

/** Sets, moves or clears a note's follow-up date, or ticks the follow-up off. */
export async function setNoteFollowUp(noteId: string, input: { remindOn?: string | null; done?: boolean }): Promise<Result> {
  const session = await assertPermission("platform.manageSchools");
  const note = await prisma.schoolNote.findUnique({ where: { id: noteId } });
  if (!note) return { error: "Note not found." };
  const remind = input.remindOn ? remindSchema.safeParse(input.remindOn) : null;
  if (remind && !remind.success) return { error: remind.error.issues[0]?.message };

  const data =
    input.done !== undefined
      ? { doneAt: input.done ? new Date() : null }
      : // A new date means a new reminder, so it goes out again.
        { remindOn: remind ? remindDate(remind.data) : null, remindedAt: null, doneAt: null };
  const updated = await prisma.schoolNote.update({ where: { id: noteId }, data });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "SchoolNote",
    entityId: noteId,
    entityLabel: "Platform note",
    before: note,
    after: updated,
    description: input.done !== undefined ? (input.done ? "Follow-up done" : "Follow-up reopened") : remind ? "Follow-up date set" : "Follow-up date cleared",
    schoolId: note.schoolId,
  });
  revalidateSchool(note.schoolId);
  revalidatePath("/dashboard");
  return { success: input.done !== undefined ? (input.done ? "Marked done." : "Reopened.") : remind ? "Reminder set." : "Reminder removed." };
}

export async function updateSchoolNote(noteId: string, input: { body?: string; pinned?: boolean }): Promise<Result> {
  const session = await assertPermission("platform.manageSchools");
  const note = await prisma.schoolNote.findUnique({ where: { id: noteId } });
  if (!note) return { error: "Note not found." };
  const body = input.body === undefined ? undefined : noteSchema.safeParse(input.body);
  if (body && !body.success) return { error: body.error.issues[0]?.message };

  const updated = await prisma.schoolNote.update({
    where: { id: noteId },
    data: { ...(body ? { body: body.data } : {}), ...(input.pinned === undefined ? {} : { pinned: input.pinned }) },
  });
  await recordAudit(session, { action: "UPDATE", entityType: "SchoolNote", entityId: noteId, entityLabel: "Platform note", before: note, after: updated, schoolId: note.schoolId });
  revalidateSchool(note.schoolId);
  return { success: input.pinned === undefined ? "Note saved." : input.pinned ? "Note pinned." : "Note unpinned." };
}

export async function deleteSchoolNote(noteId: string): Promise<Result> {
  const session = await assertPermission("platform.manageSchools");
  const note = await prisma.schoolNote.findUnique({ where: { id: noteId } });
  if (!note) return { error: "Note not found." };
  await prisma.schoolNote.delete({ where: { id: noteId } });
  await recordAudit(session, { action: "DELETE", entityType: "SchoolNote", entityId: noteId, entityLabel: "Platform note", before: note, schoolId: note.schoolId });
  revalidateSchool(note.schoolId);
  return { success: "Note deleted." };
}

// ---------------------------------------------------------------------------
// Contacts
// ---------------------------------------------------------------------------

const contactSchema = z.object({
  name: z.string().trim().min(2, "Add a name").max(120),
  title: z.string().trim().max(80).optional(),
  phone: optionalIndianPhoneSchema,
  email: optionalEmailSchema,
  notes: z.string().trim().max(500).optional(),
  isPrimary: z.boolean(),
});
export type SchoolContactInput = z.input<typeof contactSchema>;

export async function saveSchoolContact(schoolId: string, contactId: string | null, input: SchoolContactInput): Promise<Result> {
  const session = await assertPermission("platform.manageSchools");
  const parsed = contactSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const data = { name: d.name, title: d.title || null, phone: d.phone || null, email: d.email || null, notes: d.notes || null, isPrimary: d.isPrimary };

  const before = contactId ? await prisma.schoolContact.findFirst({ where: { id: contactId, schoolId } }) : null;
  if (contactId && !before) return { error: "Contact not found." };

  await prisma.$transaction(async (tx) => {
    // One primary contact per school.
    if (d.isPrimary) await tx.schoolContact.updateMany({ where: { schoolId, isPrimary: true, ...(contactId ? { id: { not: contactId } } : {}) }, data: { isPrimary: false } });
    const contact = contactId
      ? await tx.schoolContact.update({ where: { id: contactId }, data })
      : await tx.schoolContact.create({ data: { ...data, schoolId } });
    await recordAudit(
      session,
      { action: contactId ? "UPDATE" : "CREATE", entityType: "SchoolContact", entityId: contact.id, entityLabel: contact.name, before, after: contact, schoolId },
      tx
    );
  });
  revalidateSchool(schoolId);
  return { success: contactId ? "Contact saved." : "Contact added." };
}

export async function deleteSchoolContact(contactId: string): Promise<Result> {
  const session = await assertPermission("platform.manageSchools");
  const contact = await prisma.schoolContact.findUnique({ where: { id: contactId } });
  if (!contact) return { error: "Contact not found." };
  await prisma.schoolContact.delete({ where: { id: contactId } });
  await recordAudit(session, { action: "DELETE", entityType: "SchoolContact", entityId: contactId, entityLabel: contact.name, before: contact, schoolId: contact.schoolId });
  revalidateSchool(contact.schoolId);
  return { success: "Contact removed." };
}

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

const tagsSchema = z.array(tagSchema).max(12, "Up to 12 tags per school");

export async function setSchoolTags(schoolId: string, tags: string[]): Promise<Result> {
  const session = await assertPermission("platform.manageSchools");
  const parsed = tagsSchema.safeParse(tags);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid tags." };
  const school = await prisma.school.findUnique({ where: { id: schoolId } });
  if (!school) return { error: "School not found." };

  const updated = await prisma.school.update({ where: { id: schoolId }, data: { tags: [...new Set(parsed.data)] } });
  await recordAudit(session, { action: "UPDATE", entityType: "School", entityId: schoolId, entityLabel: school.name, before: school, after: updated, description: "Tags changed", schoolId });
  revalidateSchool(schoolId);
  return { success: "Tags saved." };
}

// ---------------------------------------------------------------------------
// Bulk actions on the Schools list
// ---------------------------------------------------------------------------

export type { BulkSchoolAction };

/**
 * Applies one change to many schools. Plan and module changes need the plans
 * permission; changing more than ten schools' plans at once needs a second
 * Owner to approve it (when there is one), and then runs on their approval.
 */
export async function bulkUpdateSchools(schoolIds: string[], input: BulkSchoolAction): Promise<Result & { undo?: string; pending?: boolean }> {
  const parsed = bulkSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid action." };
  const action = parsed.data;
  const session = await assertPermission(isPlanAffecting(action) ? "platform.plans" : "platform.manageSchools");
  const ids = idsSchema.safeParse(schoolIds);
  if (!ids.success) return { error: ids.error.issues[0]?.message };
  if (action.kind === "module" && !GATED_MODULES.some((m) => m.key === action.module)) return { error: "Unknown module." };

  if (isPlanAffecting(action) && ids.data.length > BULK_APPROVAL_THRESHOLD && (await secondOwnerAvailable(session.userId))) {
    await requestApproval(session, "bulk-update", `${bulkDescription(action)} for ${ids.data.length} schools`, { schoolIds: ids.data, action });
    revalidatePath("/platform/approvals");
    return { success: `That's more than ${BULK_APPROVAL_THRESHOLD} schools, so another Owner needs to approve it. They've been notified.`, pending: true };
  }

  const result = await applyBulkUpdate(session, ids.data, action);
  revalidateSchool();
  return { success: bulkResultMessage(action, result.changed, result.skipped), undo: result.undo };
}

/** Puts every school a bulk change touched back the way it was (within 10 minutes, by the same Super Admin). */
export async function undoBulkUpdate(token: string): Promise<Result> {
  const payload = typeof token === "string" ? readUndo(token) : null;
  if (!payload) return { error: "This change can't be undone." };
  const session = await assertPermission(isPlanAffecting(payload) ? "platform.plans" : "platform.manageSchools");
  if (payload.by !== session.userId) return { error: "Only the person who made this change can undo it." };
  if (Date.now() > payload.exp) return { error: `Undo is only available for ${UNDO_MINUTES} minutes.` };
  const count = await applyUndo(session, payload);
  revalidateSchool();
  return { success: `Undone for ${count} school${count === 1 ? "" : "s"}.` };
}

// ---------------------------------------------------------------------------
// Contracts and documents
// ---------------------------------------------------------------------------

const documentSchema = z.object({
  title: z.string().trim().min(2, "Name the document").max(120),
  kind: z.enum(["contract", "purchase-order", "agreement", "other"]),
  renewsOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date")
    .optional()
    .or(z.literal("")),
  file: z.object({
    fileName: z.string().min(1).max(255),
    fileUrl: uploadedFileUrl("Upload the file first."),
    fileKey: z.string().optional(),
    fileSize: z.number().int().nonnegative().optional(),
  }),
});
export type SchoolDocumentInput = z.infer<typeof documentSchema>;

async function assertDocumentAccess() {
  const session = await assertPermission("platform.manageSchools");
  if (!roleCan(session, "platform.editSchools") && !roleCan(session, "platform.billing")) throw new Error("You do not have permission to do that.");
  return session;
}

export async function addSchoolDocument(schoolId: string, input: SchoolDocumentInput): Promise<Result> {
  const session = await assertDocumentAccess();
  const parsed = documentSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid document." };
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { id: true } });
  if (!school) return { error: "School not found." };
  const d = parsed.data;
  const doc = await prisma.schoolDocument.create({
    data: {
      schoolId,
      title: d.title,
      kind: d.kind,
      renewsOn: d.renewsOn ? new Date(`${d.renewsOn}T00:00:00.000Z`) : null,
      fileName: d.file.fileName,
      fileUrl: d.file.fileUrl,
      fileKey: d.file.fileKey ?? null,
      fileSize: d.file.fileSize ?? null,
      uploadedById: session.userId,
      uploadedByName: actorName(session),
    },
  });
  await recordAudit(session, { action: "CREATE", entityType: "SchoolDocument", entityId: doc.id, entityLabel: doc.title, after: doc, schoolId });
  revalidateSchool(schoolId);
  return { success: d.renewsOn ? "Document added. Billing will be reminded 30 days before it renews." : "Document added." };
}

export async function deleteSchoolDocument(documentId: string): Promise<Result> {
  const session = await assertDocumentAccess();
  const doc = await prisma.schoolDocument.findUnique({ where: { id: documentId } });
  if (!doc) return { error: "Document not found." };
  await prisma.schoolDocument.delete({ where: { id: documentId } });
  await recordAudit(session, { action: "DELETE", entityType: "SchoolDocument", entityId: documentId, entityLabel: doc.title, before: doc, schoolId: doc.schoolId });
  revalidateSchool(doc.schoolId);
  return { success: "Document removed." };
}

// ---------------------------------------------------------------------------
// Early access
// ---------------------------------------------------------------------------

/** Switches early-access features on or off for one school. */
export async function setSchoolEarlyAccess(schoolId: string, keys: string[]): Promise<Result> {
  const session = await assertPermission("platform.editSchools");
  if (!Array.isArray(keys) || keys.some((k) => typeof k !== "string" || !isEarlyAccessKey(k))) return { error: "Unknown feature." };
  const school = await prisma.school.findUnique({ where: { id: schoolId } });
  if (!school) return { error: "School not found." };
  const updated = await prisma.school.update({ where: { id: schoolId }, data: { earlyAccess: [...new Set(keys)] } });
  await recordAudit(session, { action: "UPDATE", entityType: "School", entityId: schoolId, entityLabel: school.name, before: school, after: updated, description: "Early access changed", schoolId });
  revalidateSchool(schoolId);
  return { success: "Early access saved. The school sees it on its next page load." };
}
