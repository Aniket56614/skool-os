"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import { countWorkingDays, listWorkingDates } from "@/lib/working-days";
import { studentLeaveReviewScope } from "@/lib/student-leave";
import {
  submitStudentLeaveRequestSchema,
  reviewLeaveRequestSchema,
  cancelLeaveRequestSchema,
  type SubmitStudentLeaveRequestInput,
  type ReviewLeaveRequestInput,
  type CancelLeaveRequestInput,
} from "@/lib/validations/leave";
import { personLabel, recordAudit } from "@/lib/audit";
import type { ActionResult } from "./auth";

export async function submitStudentLeaveRequest(input: SubmitStudentLeaveRequestInput): Promise<ActionResult> {
  const session = await assertPermission("leave.applyStudent");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = submitStudentLeaveRequestSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { studentId, startDate, endDate, reason, attachments } = parsed.data;

  // A parent may only apply for a child linked to their own guardian profile.
  const student = await prisma.student.findFirst({
    where: { id: studentId, schoolId: session.schoolId, guardians: { some: { guardian: { userId: session.userId } } } },
  });
  if (!student) return { error: "Child not found." };

  const overlapping = await prisma.studentLeaveRequest.findFirst({
    where: {
      studentId,
      status: { in: ["PENDING", "APPROVED"] },
      startDate: { lte: endDate },
      endDate: { gte: startDate },
    },
  });
  if (overlapping) return { error: `${student.firstName} already has a leave request that overlaps these dates.` };

  const school = await prisma.school.findUnique({ where: { id: session.schoolId }, select: { workingDays: true } });
  const holidays = await prisma.holiday.findMany({
    where: { schoolId: session.schoolId, date: { gte: startDate, lte: endDate } },
    select: { date: true },
  });

  const days = countWorkingDays(startDate, endDate, school?.workingDays ?? [1, 2, 3, 4, 5, 6], holidays.map((h) => h.date));
  if (days === 0) return { error: "The selected range has no working days." };

  const request = await prisma.studentLeaveRequest.create({
    data: {
      schoolId: session.schoolId,
      studentId,
      requestedById: session.userId,
      startDate,
      endDate,
      days,
      reason,
      attachments: {
        create: attachments.map((file) => ({ ...file, schoolId: session.schoolId!, uploadedById: session.userId })),
      },
    },
  });
  await recordAudit(session, {
    action: "CREATE",
    entityType: "StudentLeaveRequest",
    entityId: request.id,
    entityLabel: `${personLabel(student)} — ${days} day(s)`,
    after: request,
    description: attachments.length > 0 ? `With ${attachments.length} attachment(s)` : undefined,
  });

  revalidatePath("/leave");
  revalidatePath("/leave/approvals");
  return { success: "Leave request submitted." };
}

export async function reviewStudentLeaveRequest(input: ReviewLeaveRequestInput): Promise<ActionResult> {
  const session = await assertPermission("leave.approveStudent");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = reviewLeaveRequestSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { id, decision, reviewComment } = parsed.data;

  const leaveRequest = await prisma.studentLeaveRequest.findFirst({
    where: { AND: [{ id }, studentLeaveReviewScope(session)] },
    include: { student: true },
  });
  if (!leaveRequest) return { error: "Leave request not found." };
  if (leaveRequest.status !== "PENDING") return { error: "This request has already been reviewed." };
  const requestLabel = `${personLabel(leaveRequest.student)} — ${leaveRequest.days} day(s)`;
  const reviewData = { status: decision, reviewedById: session.userId, reviewedAt: new Date(), reviewComment };

  if (decision === "REJECTED") {
    const updated = await prisma.studentLeaveRequest.update({ where: { id: leaveRequest.id }, data: reviewData });
    await recordAudit(session, {
      action: "UPDATE",
      entityType: "StudentLeaveRequest",
      entityId: leaveRequest.id,
      entityLabel: requestLabel,
      before: leaveRequest,
      after: updated,
    });
  } else {
    const school = await prisma.school.findUnique({ where: { id: session.schoolId }, select: { workingDays: true } });
    const holidays = await prisma.holiday.findMany({
      where: { schoolId: session.schoolId, date: { gte: leaveRequest.startDate, lte: leaveRequest.endDate } },
      select: { date: true },
    });
    const workingDates = listWorkingDates(
      leaveRequest.startDate,
      leaveRequest.endDate,
      school?.workingDays ?? [1, 2, 3, 4, 5, 6],
      holidays.map((h) => h.date)
    );

    await prisma.$transaction(async (tx) => {
      const updated = await tx.studentLeaveRequest.update({ where: { id: leaveRequest.id }, data: reviewData });
      await recordAudit(
        session,
        {
          action: "UPDATE",
          entityType: "StudentLeaveRequest",
          entityId: leaveRequest.id,
          entityLabel: requestLabel,
          before: leaveRequest,
          after: updated,
          description: `${workingDates.length} day(s) of student attendance set to LEAVE`,
        },
        tx
      );

      for (const date of workingDates) {
        await tx.studentAttendance.upsert({
          where: { studentId_date: { studentId: leaveRequest.studentId, date } },
          create: {
            schoolId: session.schoolId!,
            studentId: leaveRequest.studentId,
            sectionId: leaveRequest.student.sectionId,
            date,
            status: "LEAVE",
            markedById: session.userId,
          },
          update: { status: "LEAVE", markedById: session.userId, markedAt: new Date() },
        });
      }
    });
  }

  revalidatePath("/leave");
  revalidatePath("/leave/approvals");
  revalidatePath("/attendance/students");
  return { success: decision === "APPROVED" ? "Leave request approved." : "Leave request rejected." };
}

export async function cancelStudentLeaveRequest(input: CancelLeaveRequestInput): Promise<ActionResult> {
  const session = await assertPermission("leave.applyStudent");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = cancelLeaveRequestSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid input." };

  const leaveRequest = await prisma.studentLeaveRequest.findFirst({
    where: { id: parsed.data.id, schoolId: session.schoolId, requestedById: session.userId },
    include: { student: true },
  });
  if (!leaveRequest) return { error: "Leave request not found." };
  if (leaveRequest.status !== "PENDING") return { error: "Only pending requests can be cancelled." };

  const cancelled = await prisma.studentLeaveRequest.update({ where: { id: leaveRequest.id }, data: { status: "CANCELLED" } });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "StudentLeaveRequest",
    entityId: leaveRequest.id,
    entityLabel: `${personLabel(leaveRequest.student)} — ${leaveRequest.days} day(s)`,
    before: leaveRequest,
    after: cancelled,
  });

  revalidatePath("/leave");
  revalidatePath("/leave/approvals");
  return { success: "Leave request cancelled." };
}
