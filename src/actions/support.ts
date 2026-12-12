"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { SupportAccessPolicy, TicketStatus, UserRole } from "@prisma/client";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { recordAudit } from "@/lib/audit";
import { notifyUsers } from "@/lib/notifications";
import { notifySuperAdmins } from "@/lib/platform-notify";
import { roleCan } from "@/lib/rbac";
import { pendingAttachmentSchema, type PendingAttachment } from "@/lib/validations/attachment";

type Result = { error?: string; success?: string };

/** School roles that raise tickets and decide on support access. */
const LEADERSHIP: UserRole[] = ["SCHOOL_ADMIN", "PRINCIPAL", "VICE_PRINCIPAL"];

const bodySchema = z.string().trim().min(2, "Write a message").max(5000);
const attachmentsSchema = z.array(pendingAttachmentSchema).max(5, "Attach up to 5 files");

/** Attachment rows for a new ticket message; they count towards the school's storage. */
function attachmentRows(files: PendingAttachment[], schoolId: string, uploadedById: string) {
  return files.map((f) => ({ schoolId, uploadedById, fileName: f.fileName, fileUrl: f.fileUrl, fileKey: f.fileKey, fileSize: f.fileSize }));
}

async function schoolLeadershipIds(schoolId: string) {
  const users = await prisma.user.findMany({ where: { schoolId, isActive: true, role: { in: LEADERSHIP } }, select: { id: true } });
  return users.map((u) => u.id);
}

function revalidateTicket(ticketId: string) {
  revalidatePath("/help");
  revalidatePath(`/help/${ticketId}`);
  revalidatePath("/platform/tickets");
  revalidatePath(`/platform/tickets/${ticketId}`);
}

// ---------------------------------------------------------------------------
// School side
// ---------------------------------------------------------------------------

export async function createTicket(input: { subject: string; body: string; attachments?: PendingAttachment[] }): Promise<Result & { ticketId?: string }> {
  const session = await assertPermission("support.tickets");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = z
    .object({ subject: z.string().trim().min(3, "Add a subject").max(150), body: bodySchema, attachments: attachmentsSchema.default([]) })
    .safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const authorName = session.name || session.email;
  const ticket = await prisma.$transaction(async (tx) => {
    const ticket = await tx.supportTicket.create({
      data: {
        schoolId: session.schoolId!,
        createdById: session.userId,
        createdByName: authorName,
        subject: parsed.data.subject,
        messages: {
          create: {
            authorId: session.userId,
            authorName,
            fromPlatform: false,
            body: parsed.data.body,
            attachments: { create: attachmentRows(parsed.data.attachments, session.schoolId!, session.userId) },
          },
        },
      },
    });
    await recordAudit(session, { action: "CREATE", entityType: "SupportTicket", entityId: ticket.id, entityLabel: `#${ticket.number} ${ticket.subject}`, after: ticket }, tx);
    return ticket;
  });
  revalidateTicket(ticket.id);
  const school = await prisma.school.findUnique({ where: { id: session.schoolId }, select: { name: true } });
  await notifySuperAdmins({
    kind: "ticket-new",
    title: `New ticket from ${school?.name ?? "a school"}`,
    body: `#${ticket.number} ${ticket.subject}`,
    href: `/platform/tickets/${ticket.id}`,
    permission: "platform.support",
  });
  return { success: "Ticket sent to platform support.", ticketId: ticket.id };
}

async function ownTicket(ticketId: string, schoolId: string | null) {
  return schoolId ? prisma.supportTicket.findFirst({ where: { id: ticketId, schoolId } }) : null;
}

export async function replyToTicket(ticketId: string, body: string, attachments: PendingAttachment[] = []): Promise<Result> {
  const session = await assertPermission("support.tickets");
  const ticket = await ownTicket(ticketId, session.schoolId);
  if (!ticket) return { error: "Ticket not found." };
  const parsed = z.object({ body: bodySchema, attachments: attachmentsSchema }).safeParse({ body, attachments });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  await prisma.$transaction([
    prisma.supportTicketMessage.create({
      data: {
        ticketId,
        authorId: session.userId,
        authorName: session.name || session.email,
        fromPlatform: false,
        body: parsed.data.body,
        attachments: { create: attachmentRows(parsed.data.attachments, ticket.schoolId, session.userId) },
      },
    }),
    prisma.supportTicket.update({ where: { id: ticketId }, data: { status: "OPEN", lastMessageAt: new Date() } }),
  ]);
  revalidateTicket(ticketId);
  // The Super Admin looking after it hears first; unassigned tickets go to everyone on support.
  await notifySuperAdmins({
    kind: "ticket-reply",
    title: `${session.name || "The school"} replied on #${ticket.number}`,
    body: parsed.data.body.slice(0, 160),
    href: `/platform/tickets/${ticketId}`,
    ...(ticket.assignedToId ? { userIds: [ticket.assignedToId] } : { permission: "platform.support" as const }),
  });
  return { success: "Reply sent." };
}

export async function closeOwnTicket(ticketId: string): Promise<Result> {
  const session = await assertPermission("support.tickets");
  const ticket = await ownTicket(ticketId, session.schoolId);
  if (!ticket) return { error: "Ticket not found." };
  const updated = await prisma.supportTicket.update({ where: { id: ticketId }, data: { status: "RESOLVED" } });
  await recordAudit(session, { action: "UPDATE", entityType: "SupportTicket", entityId: ticketId, entityLabel: `#${ticket.number} ${ticket.subject}`, before: ticket, after: updated, description: "Closed by the school" });
  revalidateTicket(ticketId);
  return { success: "Ticket closed." };
}

export async function setSupportAccessPolicy(policy: SupportAccessPolicy): Promise<Result> {
  const session = await assertPermission("support.tickets");
  if (!session.schoolId) return { error: "No school context." };
  if (!["ALLOWED", "APPROVAL_REQUIRED", "DISABLED"].includes(policy)) return { error: "Unknown setting." };
  const school = await prisma.school.findUniqueOrThrow({ where: { id: session.schoolId } });
  const updated = await prisma.school.update({ where: { id: school.id }, data: { supportAccess: policy } });
  await recordAudit(session, { action: "UPDATE", entityType: "School", entityId: school.id, entityLabel: school.name, before: school, after: updated, description: "Support access setting changed" });
  revalidatePath("/help");
  return { success: "Support access setting saved." };
}

export async function decideSupportRequest(requestId: string, approve: boolean): Promise<Result> {
  const session = await assertPermission("support.tickets");
  const request = session.schoolId
    ? await prisma.supportAccessRequest.findFirst({ where: { id: requestId, schoolId: session.schoolId } })
    : null;
  if (!request) return { error: "Request not found." };
  if (request.status !== "PENDING") return { error: "This request has already been decided." };

  const updated = await prisma.supportAccessRequest.update({
    where: { id: requestId },
    data: { status: approve ? "APPROVED" : "DENIED", decidedByName: session.name || session.email, decidedAt: new Date() },
  });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "SupportAccessRequest",
    entityId: requestId,
    entityLabel: `Support access for ${request.superAdminName}`,
    before: request,
    after: updated,
    description: approve ? "Support access approved" : "Support access denied",
  });
  revalidatePath("/help");
  revalidatePath(`/platform/schools/${request.schoolId}`);
  return { success: approve ? "Approved. Support can sign in within the next 24 hours." : "Request denied." };
}

// ---------------------------------------------------------------------------
// Platform side
// ---------------------------------------------------------------------------

export async function platformReplyToTicket(
  ticketId: string,
  body: string,
  status: TicketStatus = "WAITING_ON_SCHOOL",
  attachments: PendingAttachment[] = []
): Promise<Result> {
  const session = await assertPermission("platform.support");
  const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) return { error: "Ticket not found." };
  const parsed = z.object({ body: bodySchema, attachments: attachmentsSchema }).safeParse({ body, attachments });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  await prisma.$transaction([
    prisma.supportTicketMessage.create({
      data: {
        ticketId,
        authorId: session.userId,
        authorName: session.name || session.email,
        fromPlatform: true,
        body: parsed.data.body,
        attachments: { create: attachmentRows(parsed.data.attachments, ticket.schoolId, session.userId) },
      },
    }),
    // Whoever answers an unassigned ticket takes it.
    prisma.supportTicket.update({
      where: { id: ticketId },
      data: { status, lastMessageAt: new Date(), ...(ticket.assignedToId ? {} : { assignedToId: session.userId }) },
    }),
  ]);
  if (ticket.createdById) {
    await notifyUsers({
      schoolId: ticket.schoolId,
      category: "GENERAL",
      title: `Support replied: ${ticket.subject}`,
      body: parsed.data.body.slice(0, 200),
      userIds: [ticket.createdById],
      relatedEntityType: "SupportTicket",
      relatedEntityId: ticketId,
      createdById: session.userId,
    });
  }
  revalidateTicket(ticketId);
  return { success: "Reply sent." };
}

/** A note for other Super Admins on the ticket. The school never sees it and isn't notified. */
export async function addInternalNote(ticketId: string, body: string, attachments: PendingAttachment[] = []): Promise<Result> {
  const session = await assertPermission("platform.support");
  const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId }, select: { id: true, schoolId: true } });
  if (!ticket) return { error: "Ticket not found." };
  const parsed = z.object({ body: bodySchema, attachments: attachmentsSchema }).safeParse({ body, attachments });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  await prisma.supportTicketMessage.create({
    data: {
      ticketId,
      authorId: session.userId,
      authorName: session.name || session.email,
      fromPlatform: true,
      isInternal: true,
      body: parsed.data.body,
      attachments: { create: attachmentRows(parsed.data.attachments, ticket.schoolId, session.userId) },
    },
  });
  revalidateTicket(ticketId);
  return { success: "Note added. Only Super Admins can see it." };
}

/** Gives the ticket to a Super Admin who handles support, or unassigns it. */
export async function assignTicket(ticketId: string, assigneeId: string | null): Promise<Result> {
  const session = await assertPermission("platform.support");
  const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) return { error: "Ticket not found." };
  if (assigneeId) {
    const assignee = await prisma.user.findUnique({ where: { id: assigneeId }, select: { role: true, isActive: true, platformRole: true } });
    if (
      !assignee ||
      assignee.role !== "SUPER_ADMIN" ||
      !assignee.isActive ||
      !roleCan({ role: "SUPER_ADMIN", platformRole: assignee.platformRole }, "platform.support")
    ) {
      return { error: "Pick an active Super Admin who handles support." };
    }
  }
  const updated = await prisma.supportTicket.update({ where: { id: ticketId }, data: { assignedToId: assigneeId } });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "SupportTicket",
    entityId: ticketId,
    entityLabel: `#${ticket.number} ${ticket.subject}`,
    before: ticket,
    after: updated,
    description: assigneeId ? "Ticket assigned" : "Ticket unassigned",
    schoolId: ticket.schoolId,
  });
  revalidateTicket(ticketId);
  if (assigneeId && assigneeId !== session.userId) {
    await notifySuperAdmins({
      kind: "ticket-assigned",
      title: `${session.name || "A Super Admin"} assigned you #${ticket.number}`,
      body: ticket.subject,
      href: `/platform/tickets/${ticketId}`,
      userIds: [assigneeId],
    });
  }
  return { success: assigneeId ? (assigneeId === session.userId ? "Assigned to you." : "Ticket assigned.") : "Ticket unassigned." };
}

// ---------------------------------------------------------------------------
// Saved replies and response time
// ---------------------------------------------------------------------------

const savedReplySchema = z.object({
  title: z.string().trim().min(2, "Name the reply").max(80),
  body: z.string().trim().min(2, "Write the reply").max(5000),
});

export async function saveSavedReply(id: string | null, input: z.infer<typeof savedReplySchema>): Promise<Result> {
  const session = await assertPermission("platform.support");
  const parsed = savedReplySchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  if (id) {
    const before = await prisma.savedReply.findUnique({ where: { id } });
    if (!before) return { error: "Saved reply not found." };
    const after = await prisma.savedReply.update({ where: { id }, data: parsed.data });
    await recordAudit(session, { action: "UPDATE", entityType: "SavedReply", entityId: id, entityLabel: after.title, before, after, schoolId: null });
  } else {
    const created = await prisma.savedReply.create({ data: { ...parsed.data, createdByName: session.name || session.email } });
    await recordAudit(session, { action: "CREATE", entityType: "SavedReply", entityId: created.id, entityLabel: created.title, after: created, schoolId: null });
  }
  revalidatePath("/platform/tickets", "layout");
  return { success: "Saved reply saved." };
}

export async function deleteSavedReply(id: string): Promise<Result> {
  const session = await assertPermission("platform.support");
  const reply = await prisma.savedReply.findUnique({ where: { id } });
  if (!reply) return { error: "Saved reply not found." };
  await prisma.savedReply.delete({ where: { id } });
  await recordAudit(session, { action: "DELETE", entityType: "SavedReply", entityId: id, entityLabel: reply.title, before: reply, schoolId: null });
  revalidatePath("/platform/tickets", "layout");
  return { success: "Saved reply deleted." };
}

/** How long a ticket may wait on support before it is flagged as late. */
export async function setTicketSlaHours(hours: number): Promise<Result> {
  const session = await assertPermission("platform.support");
  const parsed = z.number().int().min(1, "At least 1 hour").max(24 * 14, "Two weeks at most").safeParse(hours);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const before = await prisma.platformSettings.findUnique({ where: { id: "default" } });
  const after = await prisma.platformSettings.upsert({
    where: { id: "default" },
    create: { id: "default", ticketSlaHours: parsed.data },
    update: { ticketSlaHours: parsed.data },
  });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "PlatformSettings",
    entityLabel: "Ticket response time",
    before: { ticketSlaHours: before?.ticketSlaHours ?? 24 },
    after: { ticketSlaHours: after.ticketSlaHours },
    schoolId: null,
  });
  revalidatePath("/platform/tickets", "layout");
  return { success: `Tickets waiting over ${parsed.data} hours are now flagged.` };
}

export async function setTicketStatus(ticketId: string, status: TicketStatus): Promise<Result> {
  const session = await assertPermission("platform.support");
  if (!["OPEN", "WAITING_ON_SCHOOL", "RESOLVED"].includes(status)) return { error: "Unknown status." };
  const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) return { error: "Ticket not found." };
  const updated = await prisma.supportTicket.update({ where: { id: ticketId }, data: { status } });
  await recordAudit(session, { action: "UPDATE", entityType: "SupportTicket", entityId: ticketId, entityLabel: `#${ticket.number} ${ticket.subject}`, before: ticket, after: updated, schoolId: ticket.schoolId });
  revalidateTicket(ticketId);
  return { success: "Status updated." };
}

/** For schools that require approval: asks their leadership to allow a support login. */
export async function requestSupportAccess(schoolId: string, input: { mode: "READ_ONLY" | "FULL_ACCESS"; reason: string }): Promise<Result> {
  const session = await assertPermission("platform.support");
  const parsed = z
    .object({ mode: z.enum(["READ_ONLY", "FULL_ACCESS"]), reason: z.string().trim().min(5, "Say briefly why you need access").max(300) })
    .safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { supportAccess: true } });
  if (!school) return { error: "School not found." };
  if (school.supportAccess !== "APPROVAL_REQUIRED") return { error: "This school doesn't need approval for support access." };

  const request = await prisma.supportAccessRequest.create({
    data: { schoolId, superAdminId: session.userId, superAdminName: session.name || session.email, ...parsed.data },
  });
  await recordAudit(session, { action: "CREATE", entityType: "SupportAccessRequest", entityId: request.id, entityLabel: "Support access request", after: request, schoolId });
  await notifyUsers({
    schoolId,
    category: "GENERAL",
    title: "Platform support is asking to sign in",
    body: `${request.superAdminName} wants ${parsed.data.mode === "READ_ONLY" ? "read-only" : "full"} access: ${parsed.data.reason}`,
    userIds: await schoolLeadershipIds(schoolId),
    relatedEntityType: "SupportAccessRequest",
    relatedEntityId: request.id,
    createdById: session.userId,
  });
  revalidatePath(`/platform/schools/${schoolId}`);
  return { success: "Request sent to the school's admins." };
}
