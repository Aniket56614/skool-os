import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { SessionPayload } from "@/lib/auth/session";
import { recordAudit } from "@/lib/audit";
import { notifySuperAdmins } from "@/lib/platform-notify";

/**
 * Two-person approval for the riskiest platform changes: scheduling a school
 * for deletion, and plan changes across many schools at once. It only applies
 * when there are at least two active Owners, so a solo Owner is never locked out.
 */

/** A bulk plan/module change touching more schools than this needs a second Owner. */
export const BULK_APPROVAL_THRESHOLD = 10;
/** Requests nobody acts on lapse after this long. */
export const APPROVAL_HOURS = 72;

export type ApprovalKind = "delete-school" | "bulk-update";

/** Whether another active Owner exists who could approve a change by `userId`. */
export async function secondOwnerAvailable(userId: string): Promise<boolean> {
  const others = await prisma.user.count({
    where: { role: "SUPER_ADMIN", isActive: true, id: { not: userId }, OR: [{ platformRole: "OWNER" }, { platformRole: null }] },
  });
  return others > 0;
}

/** Files the request and tells the other Owners. Audited as the request itself. */
export async function requestApproval(session: SessionPayload, kind: ApprovalKind, summary: string, payload: Prisma.InputJsonValue) {
  const approval = await prisma.platformApproval.create({
    data: {
      kind,
      summary,
      payload,
      requestedById: session.userId,
      requestedByName: session.name || session.email,
      expiresAt: new Date(Date.now() + APPROVAL_HOURS * 3_600_000),
    },
  });
  await recordAudit(session, {
    action: "CREATE",
    entityType: "PlatformApproval",
    entityId: approval.id,
    entityLabel: summary,
    after: approval,
    description: "Second Owner's approval requested",
    schoolId: null,
  });
  await notifySuperAdmins({
    kind: "approval-requested",
    title: `${session.name || "A Super Admin"} needs your approval`,
    body: summary,
    href: "/platform/approvals",
    permission: "platform.editSchools",
    exceptUserId: session.userId,
  });
  return approval;
}

/** Pending requests past their time are marked expired (checked whenever the list is shown or acted on). */
export async function expireApprovals() {
  await prisma.platformApproval.updateMany({ where: { status: "PENDING", expiresAt: { lt: new Date() } }, data: { status: "EXPIRED" } });
}
