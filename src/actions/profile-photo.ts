"use server";

import { prisma } from "@/lib/db";
import { assertAuthenticated } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { revalidatePath } from "next/cache";
import { setProfilePhotoSchema, type SetProfilePhotoInput } from "@/lib/validations/profile-photo";
import { personLabel, recordAudit } from "@/lib/audit";
import type { ActionResult } from "./auth";

export async function setProfilePhoto(input: SetProfilePhotoInput): Promise<ActionResult> {
  const session = await assertAuthenticated();

  const parsed = setProfilePhotoSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { target, photoUrl } = parsed.data;
  const successMessage = photoUrl ? "Photo updated." : "Photo removed.";

  if (target.kind === "self") {
    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      select: {
        photoUrl: true,
        staff: { select: { id: true, photoUrl: true } },
        student: { select: { id: true, photoUrl: true } },
        guardian: { select: { id: true, photoUrl: true } },
      },
    });
    if (!user) return { error: "Account not found." };

    if (user.staff) await prisma.staff.update({ where: { id: user.staff.id }, data: { photoUrl } });
    else if (user.student) await prisma.student.update({ where: { id: user.student.id }, data: { photoUrl } });
    else if (user.guardian) await prisma.guardian.update({ where: { id: user.guardian.id }, data: { photoUrl } });
    else await prisma.user.update({ where: { id: session.userId }, data: { photoUrl } });

    const [entityType, profile] = user.staff
      ? ["Staff", user.staff]
      : user.student
        ? ["Student", user.student]
        : user.guardian
          ? ["Guardian", user.guardian]
          : ["User", { id: session.userId, photoUrl: user.photoUrl }];
    await recordAudit(session, {
      action: "UPDATE",
      entityType,
      entityId: profile.id,
      entityLabel: session.name,
      before: { photoUrl: profile.photoUrl },
      after: { photoUrl },
      description: "Changed their own profile photo",
    });

    revalidatePath("/", "layout");
    return { success: successMessage };
  }

  if (!session.schoolId) return { error: "No school context." };

  if (target.kind === "student") {
    if (!roleCan(session, "students.manage")) return { error: "You do not have permission to change this photo." };
    const student = await prisma.student.findFirst({ where: { id: target.id, schoolId: session.schoolId } });
    if (!student) return { error: "Student not found." };
    await prisma.student.update({ where: { id: student.id }, data: { photoUrl } });
    await recordAudit(session, {
      action: "UPDATE",
      entityType: "Student",
      entityId: student.id,
      entityLabel: `${personLabel(student)} (${student.admissionNumber})`,
      before: { photoUrl: student.photoUrl },
      after: { photoUrl },
    });
    revalidatePath(`/students/${student.id}`);
    revalidatePath("/students");
    return { success: successMessage };
  }

  if (!roleCan(session, "staff.manage")) return { error: "You do not have permission to change this photo." };
  const staff = await prisma.staff.findFirst({ where: { id: target.id, schoolId: session.schoolId } });
  if (!staff) return { error: "Staff member not found." };
  await prisma.staff.update({ where: { id: staff.id }, data: { photoUrl } });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "Staff",
    entityId: staff.id,
    entityLabel: `${personLabel(staff)} (${staff.employeeId})`,
    before: { photoUrl: staff.photoUrl },
    after: { photoUrl },
  });
  revalidatePath(`/staff/${staff.id}`);
  revalidatePath("/staff");
  return { success: successMessage };
}
