"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { createSchoolSchema, type CreateSchoolInput } from "@/lib/validations/platform";
import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import { PLAN_LABELS, SCHOOL_PLANS } from "@/lib/plans";
import { recordPlanChange, recordPlanEvents } from "@/lib/plan-events";
import { provisionSchool } from "@/lib/school-provisioning";
import { DELETION_GRACE_DAYS, scheduleSchoolDeletion } from "@/lib/school-lifecycle";
import { requestApproval, secondOwnerAvailable } from "@/lib/platform-approvals";
import type { SchoolPlan } from "@prisma/client";


export type CreateSchoolResult =
  | { error: string }
  | { success: true; schoolId: string; adminEmail: string; tempPassword: string; emailSent: boolean };

export async function createSchool(input: CreateSchoolInput): Promise<CreateSchoolResult> {
  const session = await assertPermission("platform.editSchools");
  const parsed = createSchoolSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const result = await provisionSchool(session, parsed.data);
  if ("error" in result) return result;

  revalidatePath("/platform/schools");
  return { success: true, schoolId: result.schoolId, adminEmail: result.adminEmail, tempPassword: result.tempPassword, emailSent: result.emailSent };
}

export async function toggleSchoolActive(schoolId: string): Promise<{ error?: string }> {
  const session = await assertPermission("platform.editSchools");
  const school = await prisma.school.findUniqueOrThrow({ where: { id: schoolId } });
  if (school.deletionScheduledAt) return { error: "Cancel the scheduled deletion first." };
  await prisma.$transaction(async (tx) => {
    const updated = await tx.school.update({
      where: { id: schoolId },
      data: { isActive: !school.isActive },
    });
    await recordAudit(
      session,
      {
        action: "UPDATE",
        entityType: "School",
        entityId: schoolId,
        entityLabel: school.name,
        before: school,
        after: updated,
        schoolId,
      },
      tx
    );
    await recordPlanChange(tx, school, updated, session.name || session.email);
  });

  revalidatePath("/platform/schools");
  revalidatePath(`/platform/schools/${schoolId}`);
  return {};
}

/** Moves a school to another plan. Takes effect on its users' next request. */
export async function setSchoolPlan(schoolId: string, plan: SchoolPlan): Promise<{ error?: string }> {
  const session = await assertPermission("platform.plans");
  if (!SCHOOL_PLANS.includes(plan)) return { error: "Unknown plan." };
  const school = await prisma.school.findUnique({ where: { id: schoolId } });
  if (!school) return { error: "School not found." };
  if (school.plan === plan) return {};

  await prisma.$transaction(async (tx) => {
    const updated = await tx.school.update({ where: { id: schoolId }, data: { plan } });
    await recordAudit(
      session,
      {
        action: "UPDATE",
        entityType: "School",
        entityId: schoolId,
        entityLabel: school.name,
        before: school,
        after: updated,
        description: `Plan changed from ${PLAN_LABELS[school.plan]} to ${PLAN_LABELS[plan]}`,
        schoolId,
      },
      tx
    );
    await recordPlanChange(tx, school, updated, session.name || session.email);
  });

  revalidatePath("/platform/schools");
  return {};
}

/**
 * Schedules a school for deletion (see school-lifecycle.ts). Only allowed once
 * the school is deactivated, and the caller must retype the school name.
 * With a second active Owner, it needs their approval first.
 */
export async function deleteSchool(schoolId: string, confirmName: string): Promise<{ error?: string; pending?: string }> {
  const session = await assertPermission("platform.editSchools");
  const school = await prisma.school.findUnique({ where: { id: schoolId } });
  if (!school) return { error: "School not found." };
  if (school.isActive) return { error: "Deactivate the school before deleting it." };
  if (school.deletionScheduledAt) return { error: "This school is already scheduled for deletion." };
  if (confirmName.trim() !== school.name) return { error: "School name does not match." };

  if (await secondOwnerAvailable(session.userId)) {
    const existing = await prisma.platformApproval.findFirst({
      where: { kind: "delete-school", status: "PENDING", payload: { path: ["schoolId"], equals: schoolId } },
      select: { id: true },
    });
    if (existing) return { error: "Deleting this school is already waiting for another Owner's approval." };
    await requestApproval(session, "delete-school", `Delete ${school.name} (after the ${DELETION_GRACE_DAYS}-day grace period)`, { schoolId });
    revalidatePath("/platform/approvals");
    return { pending: "Another Owner needs to approve this. They've been notified; the school is deleted only once they do." };
  }

  const result = await scheduleSchoolDeletion(session, schoolId);
  if (result.error) return result;
  revalidatePath("/platform/schools");
  revalidatePath(`/platform/schools/${schoolId}`);
  return {};
}

export async function cancelSchoolDeletion(schoolId: string): Promise<{ error?: string }> {
  const session = await assertPermission("platform.editSchools");
  const school = await prisma.school.findUnique({ where: { id: schoolId } });
  if (!school?.deletionScheduledAt) return { error: "This school is not scheduled for deletion." };

  await prisma.$transaction(async (tx) => {
    const updated = await tx.school.update({ where: { id: schoolId }, data: { deletionScheduledAt: null } });
    await recordAudit(
      session,
      {
        action: "UPDATE",
        entityType: "School",
        entityId: schoolId,
        entityLabel: school.name,
        before: school,
        after: updated,
        description: "Scheduled deletion cancelled",
        schoolId: null,
      },
      tx
    );
    await recordPlanEvents(tx, school, [{ kind: "DELETION_CANCELLED", toPlan: school.plan }], session.name || session.email);
  });

  revalidatePath("/platform/schools");
  revalidatePath(`/platform/schools/${schoolId}`);
  return {};
}
