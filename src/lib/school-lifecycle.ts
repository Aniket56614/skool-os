import "server-only";

import { prisma } from "@/lib/db";
import type { SessionPayload } from "@/lib/auth/session";
import { recordAudit } from "@/lib/audit";
import { recordPlanEvents } from "@/lib/plan-events";

/** Days between deleting a school and its data actually being purged. */
export const DELETION_GRACE_DAYS = 30;

/**
 * Schedules a deactivated school for permanent deletion after the grace
 * period. Nothing is removed yet: the daily purge job deletes it later, so
 * there is time to export its data or cancel. `note` says who approved it.
 */
export async function scheduleSchoolDeletion(session: SessionPayload, schoolId: string, note?: string): Promise<{ error?: string }> {
  const school = await prisma.school.findUnique({ where: { id: schoolId } });
  if (!school) return { error: "School not found." };
  if (school.isActive) return { error: "Deactivate the school before deleting it." };
  if (school.deletionScheduledAt) return { error: "This school is already scheduled for deletion." };

  const deletionScheduledAt = new Date(Date.now() + DELETION_GRACE_DAYS * 86_400_000);
  await prisma.$transaction(async (tx) => {
    const updated = await tx.school.update({ where: { id: schoolId }, data: { deletionScheduledAt } });
    await recordAudit(
      session,
      {
        action: "UPDATE",
        entityType: "School",
        entityId: schoolId,
        entityLabel: school.name,
        before: school,
        after: updated,
        description: `Scheduled for permanent deletion in ${DELETION_GRACE_DAYS} days${note ? ` (${note})` : ""}`,
        schoolId: null,
      },
      tx
    );
    await recordPlanEvents(tx, school, [{ kind: "DELETION_SCHEDULED", toPlan: school.plan, planExpiresAt: deletionScheduledAt, note: note ?? null }], session.name || session.email);
  });
  return {};
}
