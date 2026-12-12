import "server-only";

import type { SupportAccessMode, SupportAccessPolicy } from "@prisma/client";
import { prisma } from "@/lib/db";
import { isFeatureEnabled } from "@/lib/features";

export type SupportLoginState = {
  /** Why the button is unavailable, or null. */
  disabledReason: string | null;
  policy: SupportAccessPolicy;
  /** Who the session signs in as. */
  adminLabel: string | null;
  /** An approval from this school (last 24h, unused) for this Super Admin. */
  approved: { mode: SupportAccessMode; reason: string } | null;
  /** A request is waiting for the school to decide. */
  pending: boolean;
};

/** Everything the "Support login" button needs to know about a school, for one Super Admin. */
export async function supportLoginState(schoolId: string, superAdminId: string): Promise<SupportLoginState> {
  const [school, admin, approved, pending] = await Promise.all([
    prisma.school.findUnique({ where: { id: schoolId }, select: { isActive: true, supportAccess: true } }),
    prisma.user.findFirst({
      where: { schoolId, role: "SCHOOL_ADMIN", isActive: true },
      orderBy: { createdAt: "asc" },
      select: { email: true, staff: { select: { firstName: true, lastName: true } } },
    }),
    prisma.supportAccessRequest.findFirst({
      where: { schoolId, superAdminId, status: "APPROVED", decidedAt: { gte: new Date(Date.now() - 86_400_000) } },
      orderBy: { decidedAt: "desc" },
      select: { mode: true, reason: true },
    }),
    prisma.supportAccessRequest.count({ where: { schoolId, superAdminId, status: "PENDING" } }),
  ]);
  const policy = school?.supportAccess ?? "ALLOWED";
  const disabledReason = !isFeatureEnabled("supportLogin")
    ? "Support login is switched off in this environment."
    : !school?.isActive
      ? "Reactivate the school first."
      : !admin
        ? "The school has no active School Admin."
        : policy === "DISABLED"
          ? "This school has turned off support access."
          : null;

  return {
    disabledReason,
    policy,
    adminLabel: admin ? `${admin.staff ? `${admin.staff.firstName} ${admin.staff.lastName}` : admin.email} (${admin.email})` : null,
    approved,
    pending: pending > 0,
  };
}
