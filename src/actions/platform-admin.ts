"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { generateTempPassword, hashPassword } from "@/lib/auth/password";
import { recordAudit, personLabel } from "@/lib/audit";
import { adminPasswordResetEmail, schoolWelcomeEmail, sendEmail } from "@/lib/email";
import { emailLink } from "@/lib/app-url";
import { GATED_MODULES, planIncludes } from "@/lib/plans";
import { sendRenewalReminder } from "@/lib/billing";
import { announcementRecipients, deliverAnnouncement } from "@/lib/announcements";
import { recordPlanChange } from "@/lib/plan-events";
import { resendSuperAdminInvite } from "./platform-team";
import {
  announcementSchema,
  schoolAdminSchema,
  schoolProfileSchema,
  schoolSubscriptionSchema,
  type AnnouncementInput,
  type SchoolAdminInput,
  type SchoolProfileInput,
  type SchoolSubscriptionInput,
} from "@/lib/validations/platform";

type Result = { error?: string; success?: string };
export type AdminCredentialsResult = Result & { email?: string; tempPassword?: string; emailSent?: boolean };


function revalidateSchool(schoolId: string) {
  revalidatePath("/platform/schools");
  revalidatePath(`/platform/schools/${schoolId}`);
}

// ---------------------------------------------------------------------------
// School profile and subscription
// ---------------------------------------------------------------------------

export async function updateSchoolProfile(schoolId: string, input: SchoolProfileInput): Promise<Result> {
  const session = await assertPermission("platform.editSchools");
  const parsed = schoolProfileSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;

  const school = await prisma.school.findUnique({ where: { id: schoolId } });
  if (!school) return { error: "School not found." };

  const updated = await prisma.school.update({
    where: { id: schoolId },
    data: {
      name: d.name,
      address: d.address || null,
      city: d.city || null,
      state: d.state || null,
      pincode: d.pincode || null,
      phone: d.phone || null,
      email: d.email || null,
      website: d.website || null,
      gstin: d.gstin || null,
    },
  });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "School",
    entityId: schoolId,
    entityLabel: updated.name,
    before: school,
    after: updated,
    description: "School profile edited by Super Admin",
    schoolId,
  });

  revalidateSchool(schoolId);
  return { success: "School profile saved." };
}

export async function updateSchoolSubscription(schoolId: string, input: SchoolSubscriptionInput): Promise<Result> {
  const session = await assertPermission("platform.plans");
  const parsed = schoolSubscriptionSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;

  const school = await prisma.school.findUnique({ where: { id: schoolId } });
  if (!school) return { error: "School not found." };

  // Store only the difference from the plan, so a later plan change still
  // brings its own modules along.
  const wanted = new Set(d.modules);
  const inPlan = (key: string) => planIncludes(d.plan, GATED_MODULES.find((m) => m.key === key)!.plan);
  const extraModules = GATED_MODULES.filter((m) => wanted.has(m.key) && !inPlan(m.key)).map((m) => m.key);
  const disabledModules = GATED_MODULES.filter((m) => !wanted.has(m.key) && inPlan(m.key)).map((m) => m.key);

  // The plan runs to the end of the chosen day, Indian time (where every school is today).
  const planExpiresAt = d.planExpiresOn ? new Date(`${d.planExpiresOn}T23:59:59.999+05:30`) : null;

  await prisma.$transaction(async (tx) => {
    const updated = await tx.school.update({
      where: { id: schoolId },
      data: {
        plan: d.plan,
        planExpiresAt,
        planIsTrial: d.planIsTrial,
        extraModules,
        disabledModules,
        maxStudents: d.maxStudents,
        maxStaff: d.maxStaff,
        maxStorageMb: d.maxStorageMb,
      },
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
        description: "Plan and limits changed by Super Admin",
        schoolId,
      },
      tx
    );
    await recordPlanChange(tx, school, updated, session.name || session.email);
  });

  revalidateSchool(schoolId);
  return { success: "Plan settings saved." };
}

// ---------------------------------------------------------------------------
// School Admin logins
// ---------------------------------------------------------------------------

async function findSchoolAdmin(userId: string) {
  return prisma.user.findFirst({
    where: { id: userId, role: "SCHOOL_ADMIN", schoolId: { not: null } },
    include: { staff: true, school: { select: { id: true, name: true } } },
  });
}

/**
 * New temporary password for a School Admin, emailed to them. An admin who
 * has never signed in gets the welcome email again instead of a reset notice.
 */
export async function resetSchoolAdminPassword(userId: string): Promise<AdminCredentialsResult> {
  const session = await assertPermission("platform.support");
  const admin = await findSchoolAdmin(userId);
  if (!admin || !admin.school) return { error: "School Admin not found." };

  const tempPassword = generateTempPassword();
  await prisma.user.update({
    where: { id: admin.id },
    data: { passwordHash: await hashPassword(tempPassword), mustChangePassword: true },
  });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "User",
    entityId: admin.id,
    entityLabel: personLabel(admin.staff) ?? admin.email,
    description: admin.lastLoginAt ? "Password reset by Super Admin" : "Welcome email re-sent with a new password by Super Admin",
    schoolId: admin.school.id,
  });
  revalidateSchool(admin.school.id);

  const name = personLabel(admin.staff) ?? admin.email;
  const loginUrl = emailLink("/login");
  // The password is already changed, so a failed email must not fail the
  // action — the password is returned for the Super Admin to share instead.
  try {
    await sendEmail(
      admin.lastLoginAt
        ? adminPasswordResetEmail(admin.email, { name, password: tempPassword, loginUrl })
        : schoolWelcomeEmail(admin.email, { schoolName: admin.school.name, adminName: name, password: tempPassword, loginUrl }),
      { kind: admin.lastLoginAt ? "admin-password-reset" : "school-welcome", userId: admin.id, schoolId: admin.school.id }
    );
  } catch (error) {
    console.error(`[platform] failed to email new password to school admin ${admin.id}:`, error);
    return { success: "Password reset.", email: admin.email, emailSent: false, tempPassword };
  }
  return { success: "Password reset.", email: admin.email, emailSent: true, tempPassword };
}

export async function addSchoolAdmin(schoolId: string, input: SchoolAdminInput): Promise<AdminCredentialsResult> {
  const session = await assertPermission("platform.support");
  const parsed = schoolAdminSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;

  const [school, emailTaken, adminIds] = await Promise.all([
    prisma.school.findUnique({ where: { id: schoolId }, select: { id: true, name: true } }),
    prisma.user.findUnique({ where: { email: d.email }, select: { id: true } }),
    prisma.staff.findMany({ where: { schoolId, employeeId: { startsWith: "ADMIN-" } }, select: { employeeId: true } }),
  ]);
  if (!school) return { error: "School not found." };
  if (emailTaken) return { error: "A user with this email already exists." };

  const next = Math.max(0, ...adminIds.map((s) => Number(s.employeeId.slice(6)) || 0)) + 1;
  const employeeId = `ADMIN-${String(next).padStart(3, "0")}`;
  const tempPassword = generateTempPassword();
  const passwordHash = await hashPassword(tempPassword);

  const admin = await prisma.$transaction(async (tx) => {
    const admin = await tx.user.create({
      data: { schoolId, email: d.email, phone: d.phone || null, passwordHash, role: "SCHOOL_ADMIN", mustChangePassword: true },
    });
    const staff = await tx.staff.create({
      data: {
        schoolId,
        userId: admin.id,
        employeeId,
        firstName: d.firstName,
        lastName: d.lastName,
        designation: "School Admin",
        email: d.email,
        phone: d.phone || null,
        joiningDate: new Date(),
      },
    });
    await recordAudit(
      session,
      {
        action: "CREATE",
        entityType: "Staff",
        entityId: staff.id,
        entityLabel: `${personLabel(staff)} (${employeeId})`,
        after: staff,
        description: `School Admin login ${admin.email} added by Super Admin`,
        schoolId,
      },
      tx
    );
    return admin;
  });
  revalidateSchool(schoolId);

  try {
    await sendEmail(
      schoolWelcomeEmail(admin.email, {
        schoolName: school.name,
        adminName: `${d.firstName} ${d.lastName}`,
        password: tempPassword,
        loginUrl: emailLink("/login"),
      }),
      { kind: "school-welcome", userId: admin.id, schoolId }
    );
  } catch (error) {
    console.error(`[platform] failed to email credentials to new school admin ${admin.id}:`, error);
    return { success: "School Admin added.", email: admin.email, emailSent: false, tempPassword };
  }
  return { success: "School Admin added.", email: admin.email, emailSent: true, tempPassword };
}

/** Deactivate or reactivate a School Admin login. A school always keeps at least one active admin. */
export async function setSchoolAdminActive(userId: string, isActive: boolean): Promise<Result> {
  const session = await assertPermission("platform.support");
  const admin = await findSchoolAdmin(userId);
  if (!admin || !admin.school) return { error: "School Admin not found." };
  if (admin.isActive === isActive) return {};

  if (!isActive) {
    const others = await prisma.user.count({
      where: { schoolId: admin.school.id, role: "SCHOOL_ADMIN", isActive: true, id: { not: admin.id } },
    });
    if (others === 0) return { error: "This is the school's only active admin. Add a replacement first." };
  }

  const updated = await prisma.user.update({ where: { id: admin.id }, data: { isActive } });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "User",
    entityId: admin.id,
    entityLabel: personLabel(admin.staff) ?? admin.email,
    before: { isActive: admin.isActive },
    after: { isActive: updated.isActive },
    description: `School Admin login ${isActive ? "reactivated" : "deactivated"} by Super Admin`,
    schoolId: admin.school.id,
  });

  revalidateSchool(admin.school.id);
  return { success: isActive ? "Admin reactivated." : "Admin deactivated." };
}

// ---------------------------------------------------------------------------
// Platform announcements
// ---------------------------------------------------------------------------

export async function createPlatformAnnouncement(input: AnnouncementInput): Promise<Result> {
  const session = await assertPermission("platform.announce");
  const parsed = announcementSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const plan = d.plan === "ALL" ? null : d.plan;
  const scheduledFor = d.scheduledFor ? new Date(d.scheduledFor) : null;
  if (scheduledFor && (Number.isNaN(scheduledFor.getTime()) || scheduledFor.getTime() <= Date.now())) {
    return { error: "Pick a time in the future to schedule it, or leave it empty to send now." };
  }

  const audience = { audience: d.audience, plan, schoolIds: d.schoolIds ?? [] };
  const recipients = await announcementRecipients(audience);
  if (recipients.length === 0) return { error: "No school users match this audience." };

  const announcement = await prisma.platformAnnouncement.create({
    data: {
      title: d.title,
      body: d.body,
      ...audience,
      schoolCount: new Set(recipients.map((r) => r.schoolId)).size,
      recipientCount: recipients.length,
      createdById: session.userId,
      createdByName: session.name || session.email,
      showAsBanner: !!d.bannerUntil,
      bannerEndsAt: d.bannerUntil ? new Date(`${d.bannerUntil}T23:59:59.999+05:30`) : null,
      scheduledFor,
    },
  });
  await recordAudit(session, {
    action: "CREATE",
    entityType: "PlatformAnnouncement",
    entityId: announcement.id,
    entityLabel: announcement.title,
    after: announcement,
    schoolId: null,
  });

  revalidatePath("/platform/announcements");
  if (scheduledFor) return { success: "Scheduled. It goes out at that time." };
  const reached = (await deliverAnnouncement(announcement.id)) ?? 0;
  return {
    success: `Sent to ${reached} user${reached === 1 ? "" : "s"} in ${announcement.schoolCount} school${announcement.schoolCount === 1 ? "" : "s"}.`,
  };
}

/** Cancels an announcement that hasn't gone out yet. */
export async function cancelScheduledAnnouncement(id: string): Promise<Result> {
  const session = await assertPermission("platform.announce");
  const announcement = await prisma.platformAnnouncement.findUnique({ where: { id } });
  if (!announcement) return { error: "Announcement not found." };
  if (announcement.sentAt) return { error: "It has already been sent." };
  // Only delete while still unsent, so a send starting at this moment wins.
  const { count } = await prisma.platformAnnouncement.deleteMany({ where: { id, sentAt: null } });
  if (count === 0) return { error: "It has just been sent." };
  await recordAudit(session, {
    action: "DELETE",
    entityType: "PlatformAnnouncement",
    entityId: id,
    entityLabel: announcement.title,
    before: announcement,
    description: "Scheduled announcement cancelled",
    schoolId: null,
  });
  revalidatePath("/platform/announcements");
  return { success: "Scheduled announcement cancelled." };
}

// ---------------------------------------------------------------------------
// Copy setup from a template school
// ---------------------------------------------------------------------------

const SETUP_PARTS = ["classes", "subjects", "periods", "leaveTypes", "feeCategories"] as const;
export type SetupPart = (typeof SETUP_PARTS)[number];

/**
 * Copies setup records from another school. Anything the target already has
 * (same name/code) is left alone, so it is safe to run more than once. Periods
 * replace the target's default bell schedule, but only before any timetable
 * has been built on them.
 */
export async function copySchoolSetup(targetId: string, sourceId: string, parts: SetupPart[]): Promise<Result> {
  const session = await assertPermission("platform.editSchools");
  if (targetId === sourceId) return { error: "Pick a different school to copy from." };
  const wanted = parts.filter((p) => (SETUP_PARTS as readonly string[]).includes(p));
  if (wanted.length === 0) return { error: "Choose what to copy." };
  const [target, source] = await Promise.all([
    prisma.school.findUnique({ where: { id: targetId }, select: { id: true, name: true } }),
    prisma.school.findUnique({ where: { id: sourceId }, select: { id: true, name: true } }),
  ]);
  if (!target || !source) return { error: "School not found." };

  const copied: string[] = [];
  const notes: string[] = [];

  if (wanted.includes("classes")) {
    const classes = await prisma.schoolClass.findMany({ where: { schoolId: sourceId }, include: { sections: { select: { name: true } } } });
    await prisma.schoolClass.createMany({ data: classes.map((c) => ({ schoolId: targetId, name: c.name, order: c.order })), skipDuplicates: true });
    const targetClasses = new Map((await prisma.schoolClass.findMany({ where: { schoolId: targetId }, select: { id: true, name: true } })).map((c) => [c.name, c.id]));
    await prisma.section.createMany({
      data: classes.flatMap((c) => c.sections.map((s) => ({ schoolId: targetId, classId: targetClasses.get(c.name)!, name: s.name }))),
      skipDuplicates: true,
    });
    copied.push(`${classes.length} classes`);
  }

  if (wanted.includes("subjects")) {
    const [departments, subjects] = await Promise.all([
      prisma.department.findMany({ where: { schoolId: sourceId }, select: { id: true, name: true } }),
      prisma.subject.findMany({ where: { schoolId: sourceId }, select: { name: true, code: true, departmentId: true } }),
    ]);
    await prisma.department.createMany({ data: departments.map((d) => ({ schoolId: targetId, name: d.name })), skipDuplicates: true });
    const deptName = new Map(departments.map((d) => [d.id, d.name]));
    const targetDepts = new Map((await prisma.department.findMany({ where: { schoolId: targetId }, select: { id: true, name: true } })).map((d) => [d.name, d.id]));
    await prisma.subject.createMany({
      data: subjects.map((s) => ({
        schoolId: targetId,
        name: s.name,
        code: s.code,
        departmentId: s.departmentId ? (targetDepts.get(deptName.get(s.departmentId)!) ?? null) : null,
      })),
      skipDuplicates: true,
    });
    copied.push(`${subjects.length} subjects`);
  }

  if (wanted.includes("periods")) {
    const slots = await prisma.timetableSlot.count({ where: { schoolId: targetId } });
    if (slots > 0) {
      notes.push("periods skipped (a timetable already uses them)");
    } else {
      const periods = await prisma.timetablePeriod.findMany({ where: { schoolId: sourceId } });
      await prisma.$transaction([
        prisma.timetablePeriod.deleteMany({ where: { schoolId: targetId } }),
        prisma.timetablePeriod.createMany({
          data: periods.map((p) => ({ schoolId: targetId, name: p.name, order: p.order, startTime: p.startTime, endTime: p.endTime, isBreak: p.isBreak })),
        }),
      ]);
      copied.push(`${periods.length} periods`);
    }
  }

  if (wanted.includes("leaveTypes")) {
    const types = await prisma.leaveType.findMany({ where: { schoolId: sourceId } });
    await prisma.leaveType.createMany({
      data: types.map((t) => ({ schoolId: targetId, name: t.name, defaultAnnualQuota: t.defaultAnnualQuota, isActive: t.isActive, isPaid: t.isPaid })),
      skipDuplicates: true,
    });
    copied.push(`${types.length} leave types`);
  }

  if (wanted.includes("feeCategories")) {
    const categories = await prisma.feeCategory.findMany({ where: { schoolId: sourceId } });
    await prisma.feeCategory.createMany({
      data: categories.map((c) => ({ schoolId: targetId, name: c.name, description: c.description, isActive: c.isActive })),
      skipDuplicates: true,
    });
    copied.push(`${categories.length} fee categories`);
  }

  await recordAudit(session, {
    action: "CREATE",
    entityType: "School",
    entityId: targetId,
    entityLabel: target.name,
    description: `Setup copied from ${source.name}: ${[...copied, ...notes].join(", ")}`,
    schoolId: targetId,
  });
  revalidateSchool(targetId);
  return { success: `Copied ${copied.join(", ") || "nothing"}${notes.length ? `; ${notes.join("; ")}` : ""}.` };
}

// ---------------------------------------------------------------------------
// Re-send a failed email (from the delivery log)
// ---------------------------------------------------------------------------

/** Sends a logged email again with fresh content (credentials emails get a new temporary password). */
export async function resendLoggedEmail(logId: string): Promise<AdminCredentialsResult> {
  await assertPermission("platform.support");
  const log = await prisma.emailLog.findUnique({ where: { id: logId } });
  if (!log?.userId) return { error: "This email can't be re-sent." };

  if (log.kind === "school-welcome" || log.kind === "admin-password-reset") return resetSchoolAdminPassword(log.userId);
  if (log.kind === "renewal-reminder" && log.schoolId) {
    const sent = await sendRenewalReminder(log.schoolId, log.userId);
    return sent ? { success: "Reminder sent again." } : { error: "The reminder could not be sent." };
  }
  if (log.kind === "platform-invite") return resendSuperAdminInvite(log.userId);
  return { error: "This email can't be re-sent." };
}
