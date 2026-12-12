"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import {
  upsertTimetableSlotSchema,
  clearTimetableSlotSchema,
  upsertRoomSchema,
  upsertTimetablePeriodSchema,
  type UpsertTimetableSlotInput,
  type ClearTimetableSlotInput,
  type UpsertRoomInput,
  type UpsertTimetablePeriodInput,
} from "@/lib/validations/timetable";
import { recordAudit } from "@/lib/audit";
import { teachingStaffWhere } from "@/lib/teaching-staff";
import type { ActionResult } from "./auth";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export async function upsertTimetableSlot(input: UpsertTimetableSlotInput): Promise<ActionResult> {
  const session = await assertPermission("timetable.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = upsertTimetableSlotSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { sectionId, periodId, dayOfWeek, subjectId, staffId, roomId } = parsed.data;

  const school = await prisma.school.findUnique({ where: { id: session.schoolId }, select: { currentAcademicYearId: true } });
  if (!school?.currentAcademicYearId) return { error: "Set a current academic year in School Setup first." };
  const academicYearId = school.currentAcademicYearId;

  const [section, subject, staff, room, period] = await Promise.all([
    prisma.section.findFirst({ where: { id: sectionId, schoolId: session.schoolId } }),
    prisma.subject.findFirst({ where: { id: subjectId, schoolId: session.schoolId } }),
    prisma.staff.findFirst({ where: { id: staffId, schoolId: session.schoolId } }),
    roomId ? prisma.room.findFirst({ where: { id: roomId, schoolId: session.schoolId } }) : Promise.resolve(null),
    prisma.timetablePeriod.findFirst({ where: { id: periodId, schoolId: session.schoolId } }),
  ]);
  if (!section) return { error: "Section not found." };
  if (!subject) return { error: "Subject not found." };
  if (!staff) return { error: "Teacher not found." };
  const isTeaching = await prisma.staff.count({ where: { id: staffId, ...teachingStaffWhere } });
  const alreadyHere = await prisma.timetableSlot.count({ where: { sectionId, dayOfWeek, periodId, academicYearId, staffId } });
  if (!isTeaching && !alreadyHere) return { error: `${staff.firstName} ${staff.lastName} isn't a teacher. Add subjects to their profile first.` };
  if (roomId && !room) return { error: "Room not found." };
  if (!period) return { error: "Period not found." };
  if (period.isBreak) return { error: "Cannot schedule a class during a break period." };

  const staffConflict = await prisma.timetableSlot.findFirst({
    where: { staffId, dayOfWeek, periodId, academicYearId, sectionId: { not: sectionId } },
    include: { section: { include: { class: true } } },
  });
  if (staffConflict) {
    return {
      error: `${staff.firstName} ${staff.lastName} already has a class with ${staffConflict.section.class.name}-${staffConflict.section.name} at this time.`,
    };
  }

  if (roomId) {
    const roomConflict = await prisma.timetableSlot.findFirst({
      where: { roomId, dayOfWeek, periodId, academicYearId, sectionId: { not: sectionId } },
      include: { section: { include: { class: true } } },
    });
    if (roomConflict) {
      return {
        error: `${room?.name} is already booked by ${roomConflict.section.class.name}-${roomConflict.section.name} at this time.`,
      };
    }
  }

  const where = { sectionId_dayOfWeek_periodId_academicYearId: { sectionId, dayOfWeek, periodId, academicYearId } };
  try {
    const before = await prisma.timetableSlot.findUnique({ where });
    const slot = await prisma.timetableSlot.upsert({
      where,
      create: { schoolId: session.schoolId, sectionId, dayOfWeek, periodId, academicYearId, subjectId, staffId, roomId: roomId || null },
      update: { subjectId, staffId, roomId: roomId || null },
    });
    await recordAudit(session, {
      action: before ? "UPDATE" : "CREATE",
      entityType: "TimetableSlot",
      entityId: slot.id,
      entityLabel: `Section ${section.name}, ${DAY_NAMES[dayOfWeek] ?? dayOfWeek} ${period.name}`,
      before,
      after: slot,
      description: `${subject.name} with ${staff.firstName} ${staff.lastName}${room ? ` in ${room.name}` : ""}`,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { error: "This slot was just booked by someone else. Please refresh and try again." };
    }
    throw error;
  }

  revalidatePath("/timetable");
  revalidatePath("/timetable/teacher");
  revalidatePath("/timetable/rooms");
  return { success: "Timetable updated." };
}

export async function clearTimetableSlot(input: ClearTimetableSlotInput): Promise<ActionResult> {
  const session = await assertPermission("timetable.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = clearTimetableSlotSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid input." };
  const { sectionId, periodId, dayOfWeek } = parsed.data;

  const school = await prisma.school.findUnique({ where: { id: session.schoolId }, select: { currentAcademicYearId: true } });
  if (!school?.currentAcademicYearId) return { error: "No current academic year set." };

  const slotWhere = { schoolId: session.schoolId, sectionId, periodId, dayOfWeek, academicYearId: school.currentAcademicYearId };
  const cleared = await prisma.timetableSlot.findMany({ where: slotWhere, include: { section: true, period: true } });
  await prisma.timetableSlot.deleteMany({ where: slotWhere });
  await recordAudit(
    session,
    cleared.map((slot) => ({
      action: "DELETE" as const,
      entityType: "TimetableSlot",
      entityId: slot.id,
      entityLabel: `Section ${slot.section.name}, ${DAY_NAMES[slot.dayOfWeek] ?? slot.dayOfWeek} ${slot.period.name}`,
      before: slot,
    }))
  );

  revalidatePath("/timetable");
  revalidatePath("/timetable/teacher");
  revalidatePath("/timetable/rooms");
  return { success: "Slot cleared." };
}

export async function upsertRoom(input: UpsertRoomInput): Promise<ActionResult> {
  const session = await assertPermission("timetable.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = upsertRoomSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { id, name, capacity } = parsed.data;

  if (id) {
    const existing = await prisma.room.findFirst({ where: { id, schoolId: session.schoolId } });
    if (!existing) return { error: "Room not found." };
    const updated = await prisma.room.update({ where: { id }, data: { name, capacity } });
    await recordAudit(session, { action: "UPDATE", entityType: "Room", entityId: id, entityLabel: updated.name, before: existing, after: updated });
  } else {
    const duplicate = await prisma.room.findFirst({ where: { schoolId: session.schoolId, name } });
    if (duplicate) return { error: "A room with this name already exists." };
    const created = await prisma.room.create({ data: { schoolId: session.schoolId, name, capacity } });
    await recordAudit(session, { action: "CREATE", entityType: "Room", entityId: created.id, entityLabel: created.name, after: created });
  }

  revalidatePath("/timetable/rooms");
  return { success: "Room saved." };
}

/** Removes a room. Lessons and exam papers that used it keep running, just without a room. */
export async function deleteRoom(id: string): Promise<ActionResult> {
  const session = await assertPermission("timetable.manage");
  if (!session.schoolId) return { error: "No school context." };
  const room = await prisma.room.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!room) return { error: "Room not found." };

  // Slot.roomId has no ON DELETE action, so unlink it first; exam papers are SET NULL already.
  const [{ count }] = await prisma.$transaction([
    prisma.timetableSlot.updateMany({ where: { roomId: id }, data: { roomId: null } }),
    prisma.room.delete({ where: { id } }),
  ]);
  await recordAudit(session, { action: "DELETE", entityType: "Room", entityId: id, entityLabel: room.name, before: room });

  revalidatePath("/timetable");
  revalidatePath("/timetable/rooms");
  return { success: count > 0 ? `Room deleted and removed from ${count} timetable ${count === 1 ? "lesson" : "lessons"}.` : "Room deleted." };
}

export async function upsertTimetablePeriod(input: UpsertTimetablePeriodInput): Promise<ActionResult> {
  const session = await assertPermission("timetable.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = upsertTimetablePeriodSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { id, name, order, startTime, endTime, isBreak } = parsed.data;

  if (id) {
    const existing = await prisma.timetablePeriod.findFirst({ where: { id, schoolId: session.schoolId } });
    if (!existing) return { error: "Period not found." };
    const updated = await prisma.timetablePeriod.update({ where: { id }, data: { name, order, startTime, endTime, isBreak } });
    await recordAudit(session, {
      action: "UPDATE",
      entityType: "TimetablePeriod",
      entityId: id,
      entityLabel: updated.name,
      before: existing,
      after: updated,
    });
  } else {
    const duplicate = await prisma.timetablePeriod.findFirst({ where: { schoolId: session.schoolId, order } });
    if (duplicate) return { error: "A period with this order already exists." };
    const created = await prisma.timetablePeriod.create({ data: { schoolId: session.schoolId, name, order, startTime, endTime, isBreak } });
    await recordAudit(session, {
      action: "CREATE",
      entityType: "TimetablePeriod",
      entityId: created.id,
      entityLabel: created.name,
      after: created,
    });
  }

  revalidatePath("/timetable");
  revalidatePath("/timetable/rooms");
  return { success: "Period saved." };
}

/**
 * Removes a period and every lesson scheduled in it (all sections, all years);
 * their substitutions cascade with them. The UI warns about this before calling.
 */
export async function deleteTimetablePeriod(id: string): Promise<ActionResult> {
  const session = await assertPermission("timetable.manage");
  if (!session.schoolId) return { error: "No school context." };
  const period = await prisma.timetablePeriod.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!period) return { error: "Period not found." };

  const [{ count }] = await prisma.$transaction([
    prisma.timetableSlot.deleteMany({ where: { periodId: id, schoolId: session.schoolId } }),
    prisma.timetablePeriod.delete({ where: { id } }),
  ]);
  await recordAudit(session, {
    action: "DELETE",
    entityType: "TimetablePeriod",
    entityId: id,
    entityLabel: period.name,
    before: { ...period, lessonsRemoved: count },
  });

  revalidatePath("/timetable");
  revalidatePath("/timetable/teacher");
  revalidatePath("/timetable/rooms");
  return { success: count > 0 ? `Period deleted with ${count} scheduled ${count === 1 ? "lesson" : "lessons"}.` : "Period deleted." };
}
