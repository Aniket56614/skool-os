"use server";

import { prisma } from "@/lib/db";
import { assertPermission, assertAuthenticated } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import { countWorkingDays, listWorkingDates } from "@/lib/working-days";
import {
  submitLeaveRequestSchema,
  reviewLeaveRequestSchema,
  cancelLeaveRequestSchema,
  upsertLeaveTypeSchema,
  setLeaveBalanceSchema,
  type SubmitLeaveRequestInput,
  type ReviewLeaveRequestInput,
  type CancelLeaveRequestInput,
  type UpsertLeaveTypeInput,
  type SetLeaveBalanceInput,
} from "@/lib/validations/leave";
import { personLabel, recordAudit } from "@/lib/audit";
import type { ActionResult } from "./auth";

export async function submitLeaveRequest(input: SubmitLeaveRequestInput): Promise<ActionResult> {
  const session = await assertPermission("leave.apply");
  if (!session.schoolId || !session.staffId) return { error: "No staff profile linked to your account." };

  const parsed = submitLeaveRequestSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { leaveTypeId, startDate, endDate, reason, attachments } = parsed.data;

  const leaveType = await prisma.leaveType.findFirst({ where: { id: leaveTypeId, schoolId: session.schoolId, isActive: true } });
  if (!leaveType) return { error: "Leave type not found." };

  const overlapping = await prisma.leaveRequest.findFirst({
    where: {
      staffId: session.staffId,
      status: { in: ["PENDING", "APPROVED"] },
      startDate: { lte: endDate },
      endDate: { gte: startDate },
    },
  });
  if (overlapping) return { error: "You already have a leave request that overlaps these dates." };

  const school = await prisma.school.findUnique({ where: { id: session.schoolId }, select: { workingDays: true } });
  const holidays = await prisma.holiday.findMany({
    where: { schoolId: session.schoolId, date: { gte: startDate, lte: endDate } },
    select: { date: true },
  });

  const days = countWorkingDays(startDate, endDate, school?.workingDays ?? [1, 2, 3, 4, 5, 6], holidays.map((h) => h.date));
  if (days === 0) return { error: "The selected range has no working days." };

  const request = await prisma.leaveRequest.create({
    data: {
      schoolId: session.schoolId,
      staffId: session.staffId,
      leaveTypeId,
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
    entityType: "LeaveRequest",
    entityId: request.id,
    entityLabel: `${session.name} — ${leaveType.name}, ${days} day(s)`,
    after: request,
    description: attachments.length > 0 ? `With ${attachments.length} attachment(s)` : undefined,
  });

  revalidatePath("/leave");
  revalidatePath("/leave/approvals");
  return { success: "Leave request submitted." };
}

export async function reviewLeaveRequest(input: ReviewLeaveRequestInput): Promise<ActionResult> {
  const session = await assertPermission("leave.approve");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = reviewLeaveRequestSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { id, decision, reviewComment } = parsed.data;

  const leaveRequest = await prisma.leaveRequest.findFirst({
    where: { id, schoolId: session.schoolId },
    include: { staff: true, leaveType: true },
  });
  if (!leaveRequest) return { error: "Leave request not found." };
  if (leaveRequest.status !== "PENDING") return { error: "This request has already been reviewed." };
  const requestLabel = `${personLabel(leaveRequest.staff)} — ${leaveRequest.leaveType.name}, ${leaveRequest.days} day(s)`;

  if (decision === "REJECTED") {
    const updated = await prisma.leaveRequest.update({
      where: { id: leaveRequest.id },
      data: { status: "REJECTED", reviewedById: session.userId, reviewedAt: new Date(), reviewComment },
    });
    await recordAudit(session, {
      action: "UPDATE",
      entityType: "LeaveRequest",
      entityId: leaveRequest.id,
      entityLabel: requestLabel,
      before: leaveRequest,
      after: updated,
    });
  } else {
    const school = await prisma.school.findUnique({
      where: { id: session.schoolId },
      select: { currentAcademicYearId: true, workingDays: true },
    });
    if (!school?.currentAcademicYearId) {
      return { error: "Set a current academic year in School Setup before approving leave." };
    }

    const holidays = await prisma.holiday.findMany({
      where: { schoolId: session.schoolId, date: { gte: leaveRequest.startDate, lte: leaveRequest.endDate } },
      select: { date: true },
    });
    const workingDates = listWorkingDates(
      leaveRequest.startDate,
      leaveRequest.endDate,
      school.workingDays,
      holidays.map((h) => h.date)
    );

    await prisma.$transaction(async (tx) => {
      const updated = await tx.leaveRequest.update({
        where: { id: leaveRequest.id },
        data: { status: "APPROVED", reviewedById: session.userId, reviewedAt: new Date(), reviewComment },
      });
      await recordAudit(
        session,
        {
          action: "UPDATE",
          entityType: "LeaveRequest",
          entityId: leaveRequest.id,
          entityLabel: requestLabel,
          before: leaveRequest,
          after: updated,
          description: `Leave balance charged ${leaveRequest.days} day(s); ${workingDates.length} day(s) of staff attendance set to LEAVE`,
        },
        tx
      );

      const balance = await tx.leaveBalance.findUnique({
        where: {
          staffId_leaveTypeId_academicYearId: {
            staffId: leaveRequest.staffId,
            leaveTypeId: leaveRequest.leaveTypeId,
            academicYearId: school.currentAcademicYearId!,
          },
        },
      });
      if (balance) {
        await tx.leaveBalance.update({ where: { id: balance.id }, data: { used: { increment: leaveRequest.days } } });
      } else {
        const leaveType = await tx.leaveType.findUnique({ where: { id: leaveRequest.leaveTypeId } });
        await tx.leaveBalance.create({
          data: {
            schoolId: session.schoolId!,
            staffId: leaveRequest.staffId,
            leaveTypeId: leaveRequest.leaveTypeId,
            academicYearId: school.currentAcademicYearId!,
            allocated: leaveType?.defaultAnnualQuota ?? 0,
            used: leaveRequest.days,
          },
        });
      }

      for (const date of workingDates) {
        await tx.staffAttendance.upsert({
          where: { staffId_date: { staffId: leaveRequest.staffId, date } },
          create: {
            schoolId: session.schoolId!,
            staffId: leaveRequest.staffId,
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
  revalidatePath("/attendance/staff");
  return { success: decision === "APPROVED" ? "Leave request approved." : "Leave request rejected." };
}

export async function cancelLeaveRequest(input: CancelLeaveRequestInput): Promise<ActionResult> {
  const session = await assertAuthenticated();
  if (!session.schoolId || !session.staffId) return { error: "No staff profile linked to your account." };

  const parsed = cancelLeaveRequestSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid input." };

  const leaveRequest = await prisma.leaveRequest.findFirst({
    where: { id: parsed.data.id, schoolId: session.schoolId, staffId: session.staffId },
  });
  if (!leaveRequest) return { error: "Leave request not found." };
  if (leaveRequest.status !== "PENDING") return { error: "Only pending requests can be cancelled." };

  const cancelled = await prisma.leaveRequest.update({ where: { id: leaveRequest.id }, data: { status: "CANCELLED" } });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "LeaveRequest",
    entityId: leaveRequest.id,
    entityLabel: `${session.name} — ${leaveRequest.days} day(s)`,
    before: leaveRequest,
    after: cancelled,
  });

  revalidatePath("/leave");
  revalidatePath("/leave/approvals");
  return { success: "Leave request cancelled." };
}

export async function upsertLeaveType(input: UpsertLeaveTypeInput): Promise<ActionResult> {
  const session = await assertPermission("leave.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = upsertLeaveTypeSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { id, name, defaultAnnualQuota, isActive, isPaid } = parsed.data;

  if (id) {
    const existing = await prisma.leaveType.findFirst({ where: { id, schoolId: session.schoolId } });
    if (!existing) return { error: "Leave type not found." };
    const updated = await prisma.leaveType.update({ where: { id }, data: { name, defaultAnnualQuota, isActive, isPaid } });
    await recordAudit(session, {
      action: "UPDATE",
      entityType: "LeaveType",
      entityId: id,
      entityLabel: updated.name,
      before: existing,
      after: updated,
    });
  } else {
    const duplicate = await prisma.leaveType.findFirst({ where: { schoolId: session.schoolId, name } });
    if (duplicate) return { error: "A leave type with this name already exists." };
    const created = await prisma.leaveType.create({ data: { schoolId: session.schoolId, name, defaultAnnualQuota, isActive, isPaid } });
    await recordAudit(session, {
      action: "CREATE",
      entityType: "LeaveType",
      entityId: created.id,
      entityLabel: created.name,
      after: created,
    });
  }

  revalidatePath("/leave/settings");
  return { success: "Leave type saved." };
}

export async function setLeaveBalance(input: SetLeaveBalanceInput): Promise<ActionResult> {
  const session = await assertPermission("leave.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = setLeaveBalanceSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { staffId, leaveTypeId, allocated } = parsed.data;

  const school = await prisma.school.findUnique({ where: { id: session.schoolId }, select: { currentAcademicYearId: true } });
  if (!school?.currentAcademicYearId) return { error: "Set a current academic year in School Setup first." };

  const staff = await prisma.staff.findFirst({ where: { id: staffId, schoolId: session.schoolId } });
  if (!staff) return { error: "Staff member not found." };

  const where = {
    staffId_leaveTypeId_academicYearId: { staffId, leaveTypeId, academicYearId: school.currentAcademicYearId },
  };
  const before = await prisma.leaveBalance.findUnique({ where, include: { leaveType: true } });
  const balance = await prisma.leaveBalance.upsert({
    where,
    create: { schoolId: session.schoolId, staffId, leaveTypeId, academicYearId: school.currentAcademicYearId, allocated, used: 0 },
    update: { allocated },
    include: { leaveType: true },
  });
  await recordAudit(session, {
    action: before ? "UPDATE" : "CREATE",
    entityType: "LeaveBalance",
    entityId: balance.id,
    entityLabel: `${personLabel(staff)} — ${balance.leaveType.name}`,
    before,
    after: balance,
  });

  revalidatePath("/leave/settings");
  return { success: "Leave balance updated." };
}
