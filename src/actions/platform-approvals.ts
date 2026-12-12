"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { recordAudit } from "@/lib/audit";
import { expireApprovals } from "@/lib/platform-approvals";
import { applyBulkUpdate, bulkResultMessage, bulkSchema, idsSchema } from "@/lib/school-bulk";
import { scheduleSchoolDeletion } from "@/lib/school-lifecycle";
import { notifySuperAdmins } from "@/lib/platform-notify";

type Result = { error?: string; success?: string };

async function loadPending(id: string, userId: string) {
  await expireApprovals();
  const approval = await prisma.platformApproval.findUnique({ where: { id } });
  if (!approval) return { error: "Request not found." as const };
  if (approval.status !== "PENDING") return { error: `This request was already ${approval.status.toLowerCase()}.` as const };
  if (approval.requestedById === userId) return { error: "Someone else has to approve your own request." as const };
  return { approval };
}

/**
 * A second Owner approves: the change runs now, as them, noting who asked.
 * If it can no longer run (the school was reactivated, say), the request is
 * closed with that reason.
 */
export async function approveRequest(id: string): Promise<Result> {
  const session = await assertPermission("platform.editSchools");
  const loaded = await loadPending(id, session.userId);
  if ("error" in loaded) return { error: loaded.error };
  const { approval } = loaded;
  const note = `requested by ${approval.requestedByName}, approved by ${session.name || session.email}`;

  // Claim it first so two approvers clicking at once can't both run it.
  const claimed = await prisma.platformApproval.updateMany({
    where: { id, status: "PENDING" },
    data: { status: "APPROVED", decidedById: session.userId, decidedByName: session.name || session.email, decidedAt: new Date() },
  });
  if (claimed.count === 0) return { error: "This request was just decided by someone else." };

  let outcome: string;
  if (approval.kind === "delete-school") {
    const schoolId = z.object({ schoolId: z.string() }).parse(approval.payload).schoolId;
    const result = await scheduleSchoolDeletion(session, schoolId, note);
    outcome = result.error ? `Not run: ${result.error}` : "School scheduled for deletion.";
  } else {
    const payload = z.object({ schoolIds: idsSchema, action: bulkSchema }).safeParse(approval.payload);
    if (!payload.success) {
      outcome = "Not run: the request was malformed.";
    } else {
      const r = await applyBulkUpdate(session, payload.data.schoolIds, payload.data.action, note);
      outcome = bulkResultMessage(payload.data.action, r.changed, r.skipped);
    }
  }
  const updated = await prisma.platformApproval.update({ where: { id }, data: { outcome } });
  await recordAudit(session, { action: "UPDATE", entityType: "PlatformApproval", entityId: id, entityLabel: approval.summary, before: approval, after: updated, description: "Approved", schoolId: null });
  await notifySuperAdmins({
    kind: "approval-decided",
    title: `${session.name || "An Owner"} approved: ${approval.summary}`,
    body: outcome,
    href: "/platform/approvals",
    userIds: [approval.requestedById],
  });
  revalidatePath("/platform/approvals");
  revalidatePath("/platform/schools");
  return outcome.startsWith("Not run") ? { error: outcome } : { success: `Approved. ${outcome}` };
}

export async function rejectRequest(id: string, reason: string): Promise<Result> {
  const session = await assertPermission("platform.editSchools");
  const loaded = await loadPending(id, session.userId);
  if ("error" in loaded) return { error: loaded.error };
  const { approval } = loaded;
  const updated = await prisma.platformApproval.update({
    where: { id },
    data: { status: "REJECTED", decidedById: session.userId, decidedByName: session.name || session.email, decidedAt: new Date(), outcome: reason.trim().slice(0, 300) || null },
  });
  await recordAudit(session, { action: "UPDATE", entityType: "PlatformApproval", entityId: id, entityLabel: approval.summary, before: approval, after: updated, description: "Rejected", schoolId: null });
  await notifySuperAdmins({
    kind: "approval-decided",
    title: `${session.name || "An Owner"} rejected: ${approval.summary}`,
    body: reason.trim() || null,
    href: "/platform/approvals",
    userIds: [approval.requestedById],
  });
  revalidatePath("/platform/approvals");
  return { success: "Rejected. They've been told." };
}

/** The person who asked can withdraw a request that hasn't been decided. */
export async function withdrawRequest(id: string): Promise<Result> {
  const session = await assertPermission("platform.manageSchools");
  const approval = await prisma.platformApproval.findUnique({ where: { id } });
  if (!approval || approval.requestedById !== session.userId) return { error: "Request not found." };
  if (approval.status !== "PENDING") return { error: "It has already been decided." };
  const updated = await prisma.platformApproval.update({ where: { id }, data: { status: "REJECTED", outcome: "Withdrawn by the person who asked", decidedAt: new Date() } });
  await recordAudit(session, { action: "UPDATE", entityType: "PlatformApproval", entityId: id, entityLabel: approval.summary, before: approval, after: updated, description: "Withdrawn", schoolId: null });
  revalidatePath("/platform/approvals");
  return { success: "Request withdrawn." };
}
