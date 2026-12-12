"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { generateTempPassword, hashPassword } from "@/lib/auth/password";
import { revalidatePath } from "next/cache";
import {
  staffEditSchema,
  staffSchema,
  staffRoleSchema,
  staffStatusUpdateSchema,
  type StaffEditInput,
  type StaffInput,
} from "@/lib/validations/staff";
import { ROLE_LABELS } from "@/lib/rbac";
import { parseImportDate, type ImportResult, type ImportSkip } from "@/lib/import";
import { personLabel, recordAudit } from "@/lib/audit";
import { isForeignKeyError, staffDeletionBlockers } from "@/lib/record-removal";
import { LAST_ADMIN_ERROR, adminRoleError, isLastSchoolAdmin } from "@/lib/staff-roles";
import { checkCapacity, limitReachedMessage, remainingCapacity } from "@/lib/school-limits";
import { adminPasswordResetEmail, sendEmail } from "@/lib/email";
import { emailLink } from "@/lib/app-url";
import { emailLoginDetails } from "@/lib/portal-access";
import type { ActionResult } from "./auth";

export type CreateStaffResult = ActionResult & { tempPassword?: string; staffId?: string; emailSent?: boolean };
export type ResetStaffPasswordResult = ActionResult & { email?: string; emailSent?: boolean; tempPassword?: string };

/** The department and subject ids come from the client, so check they are this school's own before saving them. */
async function staffRefsError(schoolId: string, data: { departmentId?: string; subjectIds: string[] }): Promise<string | null> {
  const subjectIds = [...new Set(data.subjectIds)];
  const [department, subjectCount] = await Promise.all([
    data.departmentId ? prisma.department.findFirst({ where: { id: data.departmentId, schoolId }, select: { id: true } }) : true,
    subjectIds.length ? prisma.subject.count({ where: { id: { in: subjectIds }, schoolId } }) : 0,
  ]);
  if (!department) return "Department not found.";
  if (subjectCount !== subjectIds.length) return "One of the selected subjects was not found.";
  return null;
}

export async function createStaff(input: StaffInput): Promise<CreateStaffResult> {
  const session = await assertPermission("staff.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = staffSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const data = parsed.data;
  const roleError = adminRoleError(session, data.role);
  if (roleError) return { error: roleError };

  const [emailTaken, employeeIdTaken] = await Promise.all([
    prisma.user.findUnique({ where: { email: data.email } }),
    prisma.staff.findUnique({
      where: { schoolId_employeeId: { schoolId: session.schoolId, employeeId: data.employeeId } },
    }),
  ]);
  if (emailTaken) return { error: "A user with this email already exists." };
  if (employeeIdTaken) return { error: "This employee ID is already in use." };
  const refsError = await staffRefsError(session.schoolId, data);
  if (refsError) return { error: refsError };
  const overLimit = await checkCapacity(session.schoolId, "staff");
  if (overLimit) return { error: overLimit };

  const tempPassword = generateTempPassword();
  const passwordHash = await hashPassword(tempPassword);

  const staff = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        schoolId: session.schoolId!,
        email: data.email,
        phone: data.phone,
        passwordHash,
        role: data.role,
        mustChangePassword: true,
      },
    });

    const staff = await tx.staff.create({
      data: {
        schoolId: session.schoolId!,
        userId: user.id,
        employeeId: data.employeeId,
        firstName: data.firstName,
        lastName: data.lastName,
        gender: data.gender,
        dob: data.dob,
        designation: data.designation,
        departmentId: data.departmentId || null,
        phone: data.phone,
        email: data.email,
        joiningDate: data.joiningDate,
        address: data.address,
        subjects: {
          create: data.subjectIds.map((subjectId) => ({ subjectId })),
        },
      },
    });

    await recordAudit(
      session,
      {
        action: "CREATE",
        entityType: "Staff",
        entityId: staff.id,
        entityLabel: `${personLabel(staff)} (${staff.employeeId})`,
        after: { ...staff, role: user.role, subjectIds: data.subjectIds },
        description: `Login created for ${user.email} as ${ROLE_LABELS[user.role]}`,
      },
      tx
    );

    return { ...staff, user };
  });

  const emailSent = await emailLoginDetails(session.schoolId, staff.user, { name: personLabel(staff)!, password: tempPassword });
  revalidatePath("/staff");
  return { success: "Staff member added.", tempPassword, staffId: staff.id, emailSent };
}

export async function updateStaff(staffId: string, input: StaffEditInput): Promise<ActionResult> {
  const session = await assertPermission("staff.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = staffEditSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const data = parsed.data;

  const existing = await prisma.staff.findFirst({
    where: { id: staffId, schoolId: session.schoolId },
    include: { subjects: true, user: true },
  });
  if (!existing) return { error: "Staff member not found." };

  const roleChanged = existing.user.role !== data.role;
  const statusChanged = existing.employmentStatus !== data.employmentStatus;
  if (roleChanged || statusChanged) {
    if (existing.userId === session.userId) return { error: "You can't change your own role or employment status." };
    const roleError = adminRoleError(session, existing.user.role) ?? adminRoleError(session, data.role);
    if (roleError) return { error: roleError };
    const stillAdmin = data.role === "SCHOOL_ADMIN" && data.employmentStatus === "ACTIVE";
    if (existing.user.role === "SCHOOL_ADMIN" && !stillAdmin && (await isLastSchoolAdmin(session.schoolId, existing.userId))) {
      return { error: LAST_ADMIN_ERROR };
    }
    if (statusChanged && data.employmentStatus === "ACTIVE") {
      const overLimit = await checkCapacity(session.schoolId, "staff");
      if (overLimit) return { error: overLimit };
    }
  }

  const employeeIdTaken = await prisma.staff.findFirst({
    where: {
      schoolId: session.schoolId,
      employeeId: data.employeeId,
      NOT: { id: staffId },
    },
  });
  if (employeeIdTaken) return { error: "This employee ID is already in use." };
  const refsError = await staffRefsError(session.schoolId, data);
  if (refsError) return { error: refsError };

  await prisma.$transaction(async (tx) => {
    await tx.staffSubject.deleteMany({ where: { staffId } });
    const staff = await tx.staff.update({
      where: { id: staffId },
      data: {
        employeeId: data.employeeId,
        firstName: data.firstName,
        lastName: data.lastName,
        gender: data.gender,
        dob: data.dob,
        designation: data.designation,
        departmentId: data.departmentId || null,
        phone: data.phone,
        joiningDate: data.joiningDate,
        address: data.address,
        employmentStatus: data.employmentStatus,
        subjects: { create: data.subjectIds.map((subjectId) => ({ subjectId })) },
      },
    });
    // Leaving (Resigned/Terminated) switches the login off; coming back switches it on, as on the status control.
    if (roleChanged || statusChanged) {
      await tx.user.update({
        where: { id: existing.userId },
        data: { role: data.role, ...(statusChanged ? { isActive: data.employmentStatus === "ACTIVE" } : {}) },
      });
    }
    await recordAudit(
      session,
      {
        action: "UPDATE",
        entityType: "Staff",
        entityId: staffId,
        entityLabel: `${personLabel(staff)} (${staff.employeeId})`,
        before: { ...existing, role: existing.user.role, subjectIds: existing.subjects.map((s) => s.subjectId).sort() },
        after: { ...staff, role: data.role, subjectIds: [...data.subjectIds].sort() },
      },
      tx
    );
    return staff;
  });

  revalidatePath("/staff");
  revalidatePath(`/staff/${staffId}`);
  return { success: "Staff details updated." };
}

export async function updateStaffStatus(
  staffId: string,
  input: { employmentStatus: string; reason?: string }
): Promise<ActionResult> {
  const session = await assertPermission("staff.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = staffStatusUpdateSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid status." };

  const staff = await prisma.staff.findFirst({ where: { id: staffId, schoolId: session.schoolId }, include: { user: { select: { role: true } } } });
  if (!staff) return { error: "Staff member not found." };
  if (staff.userId === session.userId) return { error: "You can't change your own employment status." };
  const roleError = adminRoleError(session, staff.user.role);
  if (roleError) return { error: roleError };
  if (staff.user.role === "SCHOOL_ADMIN" && parsed.data.employmentStatus !== "ACTIVE" && (await isLastSchoolAdmin(session.schoolId, staff.userId))) {
    return { error: LAST_ADMIN_ERROR };
  }
  if (parsed.data.employmentStatus === "ACTIVE" && staff.employmentStatus !== "ACTIVE") {
    const overLimit = await checkCapacity(session.schoolId, "staff");
    if (overLimit) return { error: overLimit };
  }

  const updated = await prisma.staff.update({
    where: { id: staffId },
    data: { employmentStatus: parsed.data.employmentStatus },
  });

  const deactivated = parsed.data.employmentStatus === "TERMINATED" || parsed.data.employmentStatus === "RESIGNED";
  // Reinstated staff need their login back; leaving it off locked them out with no clue why.
  const reactivated = parsed.data.employmentStatus === "ACTIVE" && staff.employmentStatus !== "ACTIVE";
  if (deactivated || reactivated) {
    await prisma.user.update({ where: { id: staff.userId }, data: { isActive: reactivated } });
  }
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "Staff",
    entityId: staffId,
    entityLabel: `${personLabel(staff)} (${staff.employeeId})`,
    before: staff,
    after: updated,
    description: [parsed.data.reason, deactivated ? "Login deactivated" : reactivated ? "Login reactivated" : null].filter(Boolean).join(" · ") || null,
  });

  revalidatePath("/staff");
  revalidatePath(`/staff/${staffId}`);
  return { success: "Employment status updated." };
}

/**
 * Permanently deletes a staff member added by mistake, with their login.
 * Refused once they have any history (see `staffDeletionBlockers`).
 */
export async function deleteStaff(staffId: string): Promise<ActionResult> {
  const session = await assertPermission("staff.manage");
  if (!session.schoolId) return { error: "No school context." };

  const staff = await prisma.staff.findFirst({ where: { id: staffId, schoolId: session.schoolId }, include: { user: { select: { role: true } } } });
  if (!staff) return { error: "Staff member not found." };
  if (staff.userId === session.userId) return { error: "You can't delete your own staff record." };
  const roleError = adminRoleError(session, staff.user.role);
  if (roleError) return { error: roleError };
  if (staff.user.role === "SCHOOL_ADMIN" && (await isLastSchoolAdmin(session.schoolId, staff.userId))) return { error: LAST_ADMIN_ERROR };

  const blockers = await staffDeletionBlockers(staffId);
  if (blockers) return { error: `This staff member has ${blockers}, so they can't be deleted. Change their status to Resigned instead.` };

  try {
    // The login owns the staff row (it cascades), so deleting the login removes both.
    await prisma.user.delete({ where: { id: staff.userId } });
  } catch (err) {
    if (!isForeignKeyError(err)) throw err;
    return { error: "This staff member's login has created records in the system, so they can't be deleted. Change their status to Resigned instead." };
  }
  await recordAudit(session, {
    action: "DELETE",
    entityType: "Staff",
    entityId: staffId,
    entityLabel: `${personLabel(staff)} (${staff.employeeId})`,
    before: { ...staff, user: undefined, role: staff.user.role },
  });

  revalidatePath("/staff");
  return { success: "Staff member deleted." };
}

export async function resetStaffPassword(staffId: string): Promise<ResetStaffPasswordResult> {
  const session = await assertPermission("staff.manage");
  if (!session.schoolId) return { error: "No school context." };

  const staff = await prisma.staff.findFirst({
    where: { id: staffId, schoolId: session.schoolId },
    include: { user: { select: { email: true, role: true } } },
  });
  if (!staff) return { error: "Staff member not found." };
  // The new temporary password is shown to whoever resets it, so resetting an admin's is limited to admins.
  const roleError = adminRoleError(session, staff.user.role);
  if (roleError) return { error: roleError };

  const tempPassword = generateTempPassword();
  const passwordHash = await hashPassword(tempPassword);
  await prisma.user.update({
    where: { id: staff.userId },
    data: { passwordHash, mustChangePassword: true },
  });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "User",
    entityId: staff.userId,
    entityLabel: `${personLabel(staff)} (${staff.employeeId})`,
    description: "Password reset by an administrator",
  });

  // The password is already changed, so a failed email must not fail the action —
  // the temp password is returned instead for the admin to share manually.
  const email = staff.user.email;
  try {
    await sendEmail(
      adminPasswordResetEmail(email, {
        name: personLabel(staff) ?? email,
        password: tempPassword,
        loginUrl: emailLink("/login"),
      }),
      { kind: "staff-password-reset", userId: staff.userId, schoolId: session.schoolId, from: "school" }
    );
  } catch (error) {
    console.error(`[reset staff password] failed to email new password for staff ${staff.id}:`, error);
    return { success: "Password reset.", email, emailSent: false, tempPassword };
  }

  return { success: "Password reset.", email, emailSent: true };
}

// ---------------------------------------------------------------------------
// Bulk import
// ---------------------------------------------------------------------------

export type StaffImportRow = {
  row: number;
  employeeId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  role: string;
  designation: string;
  department?: string;
  gender?: string;
  dob?: string;
  joiningDate: string;
  subjects?: string;
  address?: string;
};

export type StaffImportResult = ImportResult & {
  /** Logins created by this import; temp passwords are shown once so the admin can hand them out. */
  credentials: { name: string; email: string; role: string; tempPassword: string; emailSent: boolean }[];
};

/** Accepts either the enum value ("HR_ADMIN") or the label shown in the app ("HR / Admin Staff"). */
function parseStaffRole(value: string): StaffInput["role"] | null {
  const v = value.trim();
  const byValue = staffRoleSchema.safeParse(v.toUpperCase().replace(/[\s-]+/g, "_"));
  if (byValue.success) return byValue.data;
  const byLabel = staffRoleSchema.options.find((r) => ROLE_LABELS[r].toLowerCase() === v.toLowerCase());
  return byLabel ?? null;
}

export async function importStaff(rows: StaffImportRow[]): Promise<StaffImportResult> {
  const session = await assertPermission("staff.manage");
  if (!session.schoolId) throw new Error("No school context.");
  const schoolId = session.schoolId;

  const [departments, subjects, existingStaff, existingUsers] = await Promise.all([
    prisma.department.findMany({ where: { schoolId } }),
    prisma.subject.findMany({ where: { schoolId } }),
    prisma.staff.findMany({ where: { schoolId }, select: { employeeId: true } }),
    // Emails are globally unique across schools, so check every user.
    prisma.user.findMany({
      where: { email: { in: rows.map((r) => (r.email ?? "").trim().toLowerCase()).filter(Boolean) } },
      select: { email: true },
    }),
  ]);
  const takenEmployeeIds = new Set(existingStaff.map((s) => s.employeeId.toLowerCase()));
  const takenEmails = new Set(existingUsers.map((u) => u.email.toLowerCase()));

  const skipped: ImportSkip[] = [];
  const credentials: StaffImportResult["credentials"] = [];
  let capacity = await remainingCapacity(schoolId, "staff");

  for (const row of rows) {
    const role = parseStaffRole(row.role ?? "");
    if (!role) {
      skipped.push({ row: row.row, reason: `Unknown role "${row.role}"` });
      continue;
    }
    if (adminRoleError(session, role)) {
      skipped.push({ row: row.row, reason: `Only a School Admin, Principal or Vice Principal can add a ${ROLE_LABELS[role]}` });
      continue;
    }

    let departmentId: string | undefined;
    if (row.department?.trim()) {
      const dept = departments.find((d) => d.name.toLowerCase() === row.department!.trim().toLowerCase());
      if (!dept) {
        skipped.push({ row: row.row, reason: `Department "${row.department}" not found` });
        continue;
      }
      departmentId = dept.id;
    }

    const subjectTokens = (row.subjects ?? "").split(/[;|]/).map((t) => t.trim()).filter(Boolean);
    const subjectIds: string[] = [];
    const unknownSubjects: string[] = [];
    for (const token of subjectTokens) {
      const t = token.toLowerCase();
      const subject = subjects.find((s) => s.code.toLowerCase() === t || s.name.toLowerCase() === t);
      if (subject) subjectIds.push(subject.id);
      else unknownSubjects.push(token);
    }
    if (unknownSubjects.length > 0) {
      skipped.push({ row: row.row, reason: `Subject(s) not found: ${unknownSubjects.join(", ")}` });
      continue;
    }

    const dob = row.dob?.trim() ? parseImportDate(row.dob) : undefined;
    const joiningDate = parseImportDate(row.joiningDate);
    if (dob === null || !joiningDate) {
      skipped.push({ row: row.row, reason: "Invalid date (use YYYY-MM-DD or DD-MM-YYYY)" });
      continue;
    }

    const parsed = staffSchema.safeParse({
      employeeId: row.employeeId,
      firstName: row.firstName,
      lastName: row.lastName,
      email: row.email,
      phone: row.phone,
      role,
      designation: row.designation,
      departmentId,
      gender: row.gender?.trim() ? row.gender.trim().toUpperCase() : undefined,
      dob,
      joiningDate,
      address: row.address?.trim() || undefined,
      subjectIds: [...new Set(subjectIds)],
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      skipped.push({ row: row.row, reason: `${issue?.path.join(".") || "Row"}: ${issue?.message ?? "Invalid"}` });
      continue;
    }
    const data = parsed.data;

    if (takenEmployeeIds.has(data.employeeId.toLowerCase())) {
      skipped.push({ row: row.row, reason: `Employee ID "${data.employeeId}" already exists` });
      continue;
    }
    if (takenEmails.has(data.email)) {
      skipped.push({ row: row.row, reason: `Email "${data.email}" is already used by another login` });
      continue;
    }
    if (capacity !== null && capacity <= 0) {
      skipped.push({ row: row.row, reason: limitReachedMessage("staff") });
      continue;
    }

    const tempPassword = generateTempPassword();
    try {
      const passwordHash = await hashPassword(tempPassword);
      const user = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: { schoolId, email: data.email, phone: data.phone, passwordHash, role: data.role, mustChangePassword: true },
        });
        const staff = await tx.staff.create({
          data: {
            schoolId,
            userId: user.id,
            employeeId: data.employeeId,
            firstName: data.firstName,
            lastName: data.lastName,
            gender: data.gender,
            dob: data.dob,
            designation: data.designation,
            departmentId: data.departmentId || null,
            phone: data.phone,
            email: data.email,
            joiningDate: data.joiningDate,
            address: data.address,
            subjects: { create: data.subjectIds.map((subjectId) => ({ subjectId })) },
          },
        });
        await recordAudit(
          session,
          {
            action: "CREATE",
            entityType: "Staff",
            entityId: staff.id,
            entityLabel: `${personLabel(staff)} (${staff.employeeId})`,
            after: { ...staff, role: user.role, subjectIds: data.subjectIds },
            description: `Imported from spreadsheet; login created for ${user.email} as ${ROLE_LABELS[user.role]}`,
          },
          tx
        );
        return user;
      });
      // Also guards against the same ID/email appearing twice in one file.
      takenEmployeeIds.add(data.employeeId.toLowerCase());
      takenEmails.add(data.email);
      if (capacity !== null) capacity -= 1;
      const name = `${data.firstName} ${data.lastName}`;
      const emailSent = await emailLoginDetails(schoolId, user, { name, password: tempPassword });
      credentials.push({ name, email: data.email, role: ROLE_LABELS[data.role], tempPassword, emailSent });
    } catch (err) {
      skipped.push({ row: row.row, reason: err instanceof Error ? err.message : "Unknown error" });
    }
  }

  revalidatePath("/staff");
  return { imported: credentials.length, skipped, credentials };
}
