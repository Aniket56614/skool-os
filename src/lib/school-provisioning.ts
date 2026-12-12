import "server-only";

import type { SchoolPlan } from "@prisma/client";
import { prisma } from "@/lib/db";
import { generateTempPassword, hashPassword } from "@/lib/auth/password";
import type { SessionPayload } from "@/lib/auth/session";
import { uniqueSlug } from "@/lib/slug";
import { recordAudit } from "@/lib/audit";
import { recordPlanEvents } from "@/lib/plan-events";
import { schoolWelcomeEmail, sendEmail } from "@/lib/email";
import { emailLink } from "@/lib/app-url";

export type NewSchool = {
  schoolName: string;
  city?: string | null;
  state?: string | null;
  phone?: string | null;
  email?: string | null;
  adminFirstName: string;
  adminLastName: string;
  adminEmail: string;
  adminPhone?: string | null;
  plan: SchoolPlan;
  /** Start on a trial that ends after this many days (end of that day, Indian time). */
  trialDays?: number | null;
};

export type ProvisionResult =
  | { error: string }
  | { schoolId: string; schoolName: string; adminEmail: string; tempPassword: string; emailSent: boolean };

/**
 * Creates a school with its first School Admin login, default leave types and
 * bell schedule, then emails the admin their sign-in details. Used by "New
 * school" and by approving a trial request.
 */
export async function provisionSchool(session: SessionPayload, data: NewSchool): Promise<ProvisionResult> {
  const existingEmail = await prisma.user.findUnique({ where: { email: data.adminEmail } });
  if (existingEmail) return { error: "A user with this email already exists." };

  const slug = await uniqueSlug(data.schoolName, async (candidate) => {
    const found = await prisma.school.findUnique({ where: { slug: candidate } });
    return !!found;
  });

  // Random, never derived from the school name: trial schools are public, so a pattern would be guessable.
  const tempPassword = generateTempPassword();
  const passwordHash = await hashPassword(tempPassword);
  const trialEnds = data.trialDays
    ? new Date(`${new Date(Date.now() + data.trialDays * 86_400_000).toISOString().slice(0, 10)}T23:59:59.999+05:30`)
    : null;

  const { school, admin } = await prisma.$transaction(async (tx) => {
    const school = await tx.school.create({
      data: {
        name: data.schoolName,
        slug,
        city: data.city || null,
        state: data.state || null,
        phone: data.phone || null,
        email: data.email || null,
        plan: data.plan,
        planIsTrial: !!trialEnds,
        planExpiresAt: trialEnds,
      },
    });

    const admin = await tx.user.create({
      data: {
        schoolId: school.id,
        email: data.adminEmail,
        phone: data.adminPhone ?? null,
        passwordHash,
        role: "SCHOOL_ADMIN",
        mustChangePassword: true,
      },
    });

    await tx.staff.create({
      data: {
        schoolId: school.id,
        userId: admin.id,
        employeeId: "ADMIN-001",
        firstName: data.adminFirstName,
        lastName: data.adminLastName,
        designation: "School Admin",
        email: data.adminEmail,
        phone: data.adminPhone ?? null,
        joiningDate: new Date(),
      },
    });

    await tx.leaveType.createMany({
      data: [
        { schoolId: school.id, name: "Casual Leave", defaultAnnualQuota: 12 },
        { schoolId: school.id, name: "Sick Leave", defaultAnnualQuota: 10 },
        { schoolId: school.id, name: "Earned Leave", defaultAnnualQuota: 15 },
        // Unpaid: approved days are deducted from salary in Payroll.
        { schoolId: school.id, name: "Leave Without Pay", defaultAnnualQuota: 0, isPaid: false },
      ],
    });

    await tx.timetablePeriod.createMany({
      data: [
        { schoolId: school.id, name: "Period 1", order: 1, startTime: "08:00", endTime: "08:45" },
        { schoolId: school.id, name: "Period 2", order: 2, startTime: "08:45", endTime: "09:30" },
        { schoolId: school.id, name: "Period 3", order: 3, startTime: "09:30", endTime: "10:15" },
        { schoolId: school.id, name: "Short Break", order: 4, startTime: "10:15", endTime: "10:30", isBreak: true },
        { schoolId: school.id, name: "Period 4", order: 5, startTime: "10:30", endTime: "11:15" },
        { schoolId: school.id, name: "Period 5", order: 6, startTime: "11:15", endTime: "12:00" },
        { schoolId: school.id, name: "Lunch Break", order: 7, startTime: "12:00", endTime: "12:45", isBreak: true },
        { schoolId: school.id, name: "Period 6", order: 8, startTime: "12:45", endTime: "13:30" },
        { schoolId: school.id, name: "Period 7", order: 9, startTime: "13:30", endTime: "14:15" },
        { schoolId: school.id, name: "Period 8", order: 10, startTime: "14:15", endTime: "15:00" },
      ],
    });

    await recordAudit(
      session,
      {
        action: "CREATE",
        entityType: "School",
        entityId: school.id,
        entityLabel: school.name,
        after: school,
        description: `School admin login created for ${admin.email}`,
        schoolId: school.id,
      },
      tx
    );
    await recordPlanEvents(
      tx,
      school,
      [{ kind: trialEnds ? "TRIAL_STARTED" : "CREATED", toPlan: school.plan, isTrial: !!trialEnds, planExpiresAt: trialEnds }],
      session.name || session.email
    );

    return { school, admin };
  });

  // The school is already created, so a failed email must not fail the action —
  // the Super Admin is shown the credentials to share by hand instead.
  let emailSent = true;
  try {
    await sendEmail(
      schoolWelcomeEmail(admin.email, {
        schoolName: school.name,
        adminName: `${data.adminFirstName} ${data.adminLastName}`,
        password: tempPassword,
        loginUrl: emailLink("/login"),
      }),
      { kind: "school-welcome", userId: admin.id, schoolId: school.id }
    );
  } catch (error) {
    emailSent = false;
    console.error(`[create school] failed to email credentials for school ${school.id}:`, error);
  }

  return { schoolId: school.id, schoolName: school.name, adminEmail: admin.email, tempPassword, emailSent };
}
