import type { UserRole } from "@prisma/client";
import { roleCan } from "@/lib/rbac";

export const LAB_TYPE_LABELS: Record<string, string> = {
  COMPUTER: "Computer lab",
  PHYSICS: "Physics lab",
  CHEMISTRY: "Chemistry lab",
  BIOLOGY: "Biology lab",
  LANGUAGE: "Language lab",
  OTHER: "Other",
};

/**
 * Whether someone may change a lab's equipment and bookings. Leadership
 * (`labs.manage`) can change every lab; a teacher or lab assistant
 * (`labs.manageAssigned`) only the labs they are the in-charge of.
 */
export function canManageLab(user: { role: UserRole; modules?: readonly string[] | null; staffId: string | null }, lab: { inChargeId: string | null }) {
  if (roleCan(user, "labs.manage")) return true;
  return roleCan(user, "labs.manageAssigned") && !!user.staffId && lab.inChargeId === user.staffId;
}

/** "HH:MM" → minutes after midnight. */
export function minutesOf(time: string) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/** Two time ranges on the same day overlap (touching end-to-start does not). */
export function timesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string) {
  return minutesOf(aStart) < minutesOf(bEnd) && minutesOf(bStart) < minutesOf(aEnd);
}
