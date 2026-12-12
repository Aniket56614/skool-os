"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import {
  academicYearSchema,
  schoolLogoSchema,
  schoolProfileSchema,
  type AcademicYearInput,
  type SchoolLogoInput,
  type SchoolProfileInput,
} from "@/lib/validations/school";
import { auditRows, recordAudit } from "@/lib/audit";
import type { ActionResult } from "./auth";

export async function updateSchoolProfile(input: SchoolProfileInput): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = schoolProfileSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const before = await prisma.school.findUnique({ where: { id: session.schoolId } });
  const school = await prisma.school.update({
    where: { id: session.schoolId },
    data: {
      name: parsed.data.name,
      address: parsed.data.address || null,
      city: parsed.data.city || null,
      state: parsed.data.state || null,
      pincode: parsed.data.pincode || null,
      phone: parsed.data.phone || null,
      email: parsed.data.email || null,
      website: parsed.data.website || null,
      workingDays: parsed.data.workingDays,
      teachersCanEditAttendance: parsed.data.teachersCanEditAttendance,
    },
  });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "School",
    entityId: school.id,
    entityLabel: school.name,
    before,
    after: school,
  });

  revalidatePath("/school-setup");
  return { success: "School profile updated." };
}

export async function createAcademicYear(input: AcademicYearInput): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = academicYearSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const existing = await prisma.academicYear.findUnique({
    where: { schoolId_name: { schoolId: session.schoolId, name: parsed.data.name } },
  });
  if (existing) return { error: "An academic year with this name already exists." };

  const year = await prisma.academicYear.create({
    data: {
      schoolId: session.schoolId,
      name: parsed.data.name,
      startDate: parsed.data.startDate,
      endDate: parsed.data.endDate,
    },
  });
  await recordAudit(session, {
    action: "CREATE",
    entityType: "AcademicYear",
    entityId: year.id,
    entityLabel: year.name,
    after: year,
  });

  revalidatePath("/school-setup");
  return { success: "Academic year created." };
}

export async function setCurrentAcademicYear(academicYearId: string): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };

  const year = await prisma.academicYear.findFirst({
    where: { id: academicYearId, schoolId: session.schoolId },
  });
  if (!year) return { error: "Academic year not found." };

  await prisma.$transaction([
    prisma.academicYear.updateMany({
      where: { schoolId: session.schoolId },
      data: { isActive: false },
    }),
    prisma.academicYear.update({ where: { id: year.id }, data: { isActive: true } }),
    prisma.school.update({
      where: { id: session.schoolId },
      data: { currentAcademicYearId: year.id },
    }),
    prisma.auditLog.createMany({
      data: auditRows(session, {
        action: "UPDATE",
        entityType: "School",
        entityId: session.schoolId,
        entityLabel: year.name,
        description: `Set "${year.name}" as the current academic session`,
      }),
    }),
  ]);

  revalidatePath("/school-setup");
  return { success: `"${year.name}" is now the current academic session.` };
}

export async function setSchoolLogo(input: SchoolLogoInput): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = schoolLogoSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const before = await prisma.school.findUnique({ where: { id: session.schoolId } });
  const school = await prisma.school.update({ where: { id: session.schoolId }, data: { logoUrl: parsed.data.logoUrl } });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "School",
    entityId: school.id,
    entityLabel: school.name,
    before,
    after: school,
    description: parsed.data.logoUrl ? "Changed the school logo" : "Removed the school logo",
  });

  revalidatePath("/school-setup");
  return { success: parsed.data.logoUrl ? "Logo updated." : "Logo removed." };
}

export async function updateAcademicYear(id: string, input: AcademicYearInput): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = academicYearSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const year = await prisma.academicYear.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!year) return { error: "Academic year not found." };
  const clash = await prisma.academicYear.findFirst({
    where: { schoolId: session.schoolId, name: parsed.data.name, NOT: { id } },
  });
  if (clash) return { error: "An academic year with this name already exists." };

  const updated = await prisma.academicYear.update({
    where: { id },
    data: { name: parsed.data.name, startDate: parsed.data.startDate, endDate: parsed.data.endDate },
  });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "AcademicYear",
    entityId: id,
    entityLabel: updated.name,
    before: year,
    after: updated,
  });

  revalidatePath("/school-setup");
  return { success: "Academic year updated." };
}

/**
 * Fees, exams, timetables, leave balances and syllabus all cascade from an
 * academic year, so only an unused, non-current year (typically a typo) can go.
 */
export async function deleteAcademicYear(id: string): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };

  const year = await prisma.academicYear.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!year) return { error: "Academic year not found." };
  if (year.isActive) return { error: "This is the current session. Set another year as current before deleting it." };

  const where = { academicYearId: id };
  const counts = await Promise.all([
    prisma.feeStructure.count({ where }),
    prisma.feePayment.count({ where }),
    prisma.exam.count({ where }),
    prisma.timetableSlot.count({ where }),
    prisma.syllabusUnit.count({ where }),
    prisma.leaveBalance.count({ where }),
  ]);
  if (counts.some((n) => n > 0)) {
    return { error: `Can't delete "${year.name}": fees, exams, timetables or other records already belong to it.` };
  }

  // Holidays linked to the year keep their dates; only the link is cleared.
  await prisma.academicYear.delete({ where: { id } });
  await recordAudit(session, { action: "DELETE", entityType: "AcademicYear", entityId: id, entityLabel: year.name, before: year });

  revalidatePath("/school-setup");
  return { success: "Academic year deleted." };
}
