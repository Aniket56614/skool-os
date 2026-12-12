"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { assertAuthenticated, assertPermission } from "@/lib/auth/guard";
import type { SessionPayload } from "@/lib/auth/session";
import { personLabel, recordAudit } from "@/lib/audit";
import { roleCan } from "@/lib/rbac";
import { notifyUsers } from "@/lib/notifications";
import { sessionIncludes, slotTimes } from "@/lib/ptm";
import { displayTime, longDay, parseDay, schoolToday } from "@/lib/school-day";
import { ptmBookingSchema, ptmNoteSchema, ptmSessionSchema } from "@/lib/validations/ptm";
import type { ActionResult } from "./auth";

type FormValues = Record<string, string>;

const blank = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

function revalidatePtm(sessionId?: string) {
  revalidatePath("/ptm");
  revalidatePath("/calendar");
  if (sessionId) revalidatePath(`/ptm/${sessionId}`);
}

/** The families of every active student in the session's sections: guardian logins, and the students (for guardians reached by phone). */
async function families(schoolId: string, sectionIds: string[], onlyStudentIds?: string[]) {
  const students = await prisma.student.findMany({
    where: { schoolId, status: "ACTIVE", ...(sectionIds.length ? { sectionId: { in: sectionIds } } : {}), ...(onlyStudentIds ? { id: { in: onlyStudentIds } } : {}) },
    select: { id: true, guardians: { select: { guardian: { select: { userId: true } } } } },
  });
  return {
    userIds: students.flatMap((s) => s.guardians.flatMap((g) => (g.guardian.userId ? [g.guardian.userId] : []))),
    familyOfStudentIds: students.map((s) => s.id),
  };
}

export async function createPtmSession(values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("ptm.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;
  const parsed = ptmSessionSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const date = parseDay(d.date);
  if (!date) return { error: "Pick a real date." };
  if (date < schoolToday()) return { error: "Pick today or a later date." };
  if (slotTimes(d.startTime, d.endTime, d.slotMinutes).length === 0) return { error: "The time window is shorter than one slot." };

  const wanted = (d.sectionIds ?? "").split(",").filter(Boolean);
  const sectionIds = wanted.length ? (await prisma.section.findMany({ where: { schoolId, id: { in: wanted } }, select: { id: true } })).map((s) => s.id) : [];

  const created = await prisma.$transaction(async (tx) => {
    const row = await tx.ptmSession.create({
      data: { schoolId, title: d.title, date, startTime: d.startTime, endTime: d.endTime, slotMinutes: d.slotMinutes, sectionIds, instructions: blank(d.instructions), createdById: session.userId },
    });
    await recordAudit(session, { action: "CREATE", entityType: "PtmSession", entityId: row.id, entityLabel: row.title, after: row }, tx);
    return row;
  });

  if (d.notify === "yes") {
    await notifyUsers({
      schoolId,
      category: "GENERAL",
      title: `Book your parent–teacher meeting: ${created.title}`,
      body: `${longDay(created.date)}, ${displayTime(created.startTime)} – ${displayTime(created.endTime)}. Pick a time that suits you to meet the class teacher.`,
      ...(await families(schoolId, sectionIds)),
      relatedEntityType: "PtmSession",
      relatedEntityId: created.id,
      createdById: session.userId,
    });
  }
  revalidatePtm();
  return { success: d.notify === "yes" ? `${created.title} scheduled and families asked to book.` : `${created.title} scheduled.` };
}

/**
 * Edits a meeting. Name and note always; the date, times and classes only in
 * ways that keep every existing booking valid (each booked time must still be
 * a slot, and every booked child's class must still take part). Families who
 * booked are told when the date or time moves.
 */
export async function updatePtmSession(sessionId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("ptm.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;
  const row = await prisma.ptmSession.findFirst({
    where: { id: sessionId, schoolId },
    include: { bookings: { where: { status: { not: "NO_SHOW" } }, select: { slotTime: true, studentId: true, student: { select: { sectionId: true } } } } },
  });
  if (!row) return { error: "Meeting not found." };

  const parsed = ptmSessionSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const date = parseDay(d.date);
  if (!date) return { error: "Pick a real date." };
  const moved = date.getTime() !== row.date.getTime() || d.startTime !== row.startTime || d.endTime !== row.endTime || d.slotMinutes !== row.slotMinutes;
  if (moved && date < schoolToday()) return { error: "Pick today or a later date." };

  const slots = new Set(slotTimes(d.startTime, d.endTime, d.slotMinutes));
  if (slots.size === 0) return { error: "The time window is shorter than one slot." };
  const lost = row.bookings.filter((b) => !slots.has(b.slotTime));
  if (lost.length > 0) {
    return { error: `${lost.length} booking(s) are at times that wouldn't exist with these timings (e.g. ${displayTime(lost[0].slotTime)}). Keep those times, or cancel those bookings first.` };
  }

  const wanted = (d.sectionIds ?? "").split(",").filter(Boolean);
  const sectionIds = wanted.length ? (await prisma.section.findMany({ where: { schoolId, id: { in: wanted } }, select: { id: true } })).map((s) => s.id) : [];
  const dropped = row.bookings.filter((b) => !sessionIncludes({ sectionIds }, b.student.sectionId));
  if (dropped.length > 0) return { error: `${dropped.length} booked famil${dropped.length === 1 ? "y is" : "ies are"} in classes you've taken out. Keep those classes, or cancel their bookings first.` };

  const { bookings, ...before } = row;
  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.ptmSession.update({
      where: { id: row.id },
      data: { title: d.title, date, startTime: d.startTime, endTime: d.endTime, slotMinutes: d.slotMinutes, sectionIds, instructions: blank(d.instructions) },
    });
    await recordAudit(session, { action: "UPDATE", entityType: "PtmSession", entityId: row.id, entityLabel: saved.title, before, after: saved }, tx);
    return saved;
  });

  if (moved && bookings.length > 0) {
    await notifyUsers({
      schoolId,
      category: "GENERAL",
      title: `Meeting changed: ${updated.title}`,
      body: `Now on ${longDay(updated.date)}, ${displayTime(updated.startTime)} – ${displayTime(updated.endTime)}. Your booked time is unchanged; check it on the PTM page.`,
      ...(await families(schoolId, [], bookings.map((b) => b.studentId))),
      relatedEntityType: "PtmSession",
      relatedEntityId: row.id,
      createdById: session.userId,
    });
  }
  revalidatePtm(row.id);
  return { success: moved && bookings.length > 0 ? "Meeting updated and booked families told." : "Meeting updated." };
}

export async function setPtmBookingOpen(sessionId: string, open: boolean): Promise<ActionResult> {
  const session = await assertPermission("ptm.manage");
  const row = await prisma.ptmSession.findFirst({ where: { id: sessionId, schoolId: session.schoolId ?? "" } });
  if (!row) return { error: "Meeting not found." };
  await prisma.$transaction(async (tx) => {
    const updated = await tx.ptmSession.update({ where: { id: row.id }, data: { bookingOpen: open } });
    await recordAudit(session, { action: "UPDATE", entityType: "PtmSession", entityId: row.id, entityLabel: row.title, before: row, after: updated }, tx);
  });
  revalidatePtm(sessionId);
  return { success: open ? "Families can book again." : "Booking closed. Teachers can still add families." };
}

export async function deletePtmSession(sessionId: string): Promise<ActionResult> {
  const session = await assertPermission("ptm.manage");
  const row = await prisma.ptmSession.findFirst({ where: { id: sessionId, schoolId: session.schoolId ?? "" }, include: { _count: { select: { bookings: true } } } });
  if (!row) return { error: "Meeting not found." };
  // Read before deleting: the bookings go with the meeting, and their families should hear it's off.
  const booked = row.date >= schoolToday() ? await prisma.ptmBooking.findMany({ where: { sessionId: row.id }, select: { studentId: true } }) : [];
  await prisma.$transaction(async (tx) => {
    await tx.ptmSession.delete({ where: { id: row.id } });
    await recordAudit(session, { action: "DELETE", entityType: "PtmSession", entityId: row.id, entityLabel: row.title, before: row, description: `Deleted with ${row._count.bookings} booking(s)` }, tx);
  });
  if (booked.length > 0 && row.schoolId) {
    await notifyUsers({
      schoolId: row.schoolId,
      category: "GENERAL",
      title: `Meeting cancelled: ${row.title}`,
      body: `The parent–teacher meeting on ${longDay(row.date)} has been cancelled, along with your booking.`,
      ...(await families(row.schoolId, [], booked.map((b) => b.studentId))),
      relatedEntityType: "PtmSession",
      relatedEntityId: row.id,
      createdById: session.userId,
    });
  }
  revalidatePtm();
  return { success: `${row.title} deleted.` };
}

export async function remindUnbookedFamilies(sessionId: string): Promise<ActionResult> {
  const session = await assertPermission("ptm.manage");
  const schoolId = session.schoolId ?? "";
  const row = await prisma.ptmSession.findFirst({ where: { id: sessionId, schoolId }, include: { bookings: { select: { studentId: true } } } });
  if (!row) return { error: "Meeting not found." };
  if (row.date < schoolToday()) return { error: "This meeting has already happened." };
  const booked = new Set(row.bookings.map((b) => b.studentId));
  const students = await prisma.student.findMany({
    where: { schoolId, status: "ACTIVE", ...(row.sectionIds.length ? { sectionId: { in: row.sectionIds } } : {}) },
    select: { id: true },
  });
  const unbooked = students.filter((s) => !booked.has(s.id)).map((s) => s.id);
  if (unbooked.length === 0) return { success: "Every family has booked already." };
  const audience = await families(schoolId, [], unbooked);
  await notifyUsers({
    schoolId,
    category: "GENERAL",
    title: `Reminder: book your parent–teacher meeting`,
    body: `${row.title} is on ${longDay(row.date)}. Slots are filling up, so please pick a time.`,
    ...audience,
    relatedEntityType: "PtmSession",
    relatedEntityId: row.id,
    createdById: session.userId,
  });
  return { success: `Reminded the families of ${unbooked.length} student${unbooked.length === 1 ? "" : "s"}.` };
}

/** Who may book or change a child's meeting: their parent, their class teacher, or a PTM admin. */
async function bookingAccess(session: SessionPayload, studentId: string) {
  const student = await prisma.student.findFirst({
    where: { id: studentId, schoolId: session.schoolId ?? "" },
    include: { section: { select: { classTeacherId: true } }, guardians: { select: { guardian: { select: { userId: true } } } } },
  });
  if (!student) return null;
  const isManager = roleCan(session, "ptm.manage");
  const isClassTeacher = roleCan(session, "ptm.conduct") && !!session.staffId && student.section.classTeacherId === session.staffId;
  const isParent = roleCan(session, "ptm.book") && student.guardians.some((g) => g.guardian.userId === session.userId);
  if (!isManager && !isClassTeacher && !isParent) return null;
  return { student, isManager, isClassTeacher, isParent };
}

export async function bookPtmSlot(sessionId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertAuthenticated();
  const parsed = ptmBookingSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;

  const access = await bookingAccess(session, d.studentId);
  if (!access) return { error: "You can't book a meeting for this student." };
  const row = await prisma.ptmSession.findFirst({ where: { id: sessionId, schoolId: session.schoolId ?? "" } });
  if (!row) return { error: "Meeting not found." };
  if (!sessionIncludes(row, access.student.sectionId)) return { error: "This meeting isn't for this child's class." };
  if (row.date < schoolToday()) return { error: "This meeting has already happened." };
  if (access.isParent && !access.isManager && !row.bookingOpen) return { error: "Booking has closed. Please contact the class teacher." };
  const teacherId = access.student.section.classTeacherId;
  if (!teacherId) return { error: "This class has no class teacher yet, so there's no one to book with. Please contact the office." };
  if (!slotTimes(row.startTime, row.endTime, row.slotMinutes).includes(d.slotTime)) return { error: "That isn't one of the meeting times." };

  const existing = await prisma.ptmBooking.findUnique({ where: { sessionId_studentId: { sessionId, studentId: d.studentId } } });
  try {
    await prisma.$transaction(async (tx) => {
      if (existing) {
        const updated = await tx.ptmBooking.update({
          where: { id: existing.id },
          data: { slotTime: d.slotTime, staffId: teacherId, parentNote: d.parentNote !== undefined ? blank(d.parentNote) : existing.parentNote, bookedById: session.userId },
        });
        await recordAudit(session, { action: "UPDATE", entityType: "PtmBooking", entityId: existing.id, entityLabel: `${personLabel(access.student)} · ${row.title}`, before: existing, after: updated }, tx);
      } else {
        const created = await tx.ptmBooking.create({
          data: { schoolId: row.schoolId, sessionId, studentId: d.studentId, staffId: teacherId, slotTime: d.slotTime, parentNote: blank(d.parentNote), bookedById: session.userId },
        });
        await recordAudit(session, { action: "CREATE", entityType: "PtmBooking", entityId: created.id, entityLabel: `${personLabel(access.student)} · ${row.title}`, after: created }, tx);
      }
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { error: "Someone just took that time. Please pick another." };
    throw err;
  }

  // The other side hears about it: the teacher when a parent books, the family when the school books for them.
  if (access.isParent) {
    const teacher = await prisma.staff.findUnique({ where: { id: teacherId }, select: { userId: true } });
    if (teacher) {
      await notifyUsers({
        schoolId: row.schoolId,
        category: "GENERAL",
        title: `PTM booked: ${personLabel(access.student)}`,
        body: `${displayTime(d.slotTime)} on ${longDay(row.date)}${d.parentNote ? ` · "${d.parentNote}"` : ""}`,
        userIds: [teacher.userId],
        relatedEntityType: "PtmSession",
        relatedEntityId: row.id,
        createdById: session.userId,
      });
    }
  } else {
    await notifyUsers({
      schoolId: row.schoolId,
      category: "GENERAL",
      title: `Your parent–teacher meeting is booked`,
      body: `${personLabel(access.student)}: ${displayTime(d.slotTime)} on ${longDay(row.date)}.`,
      userIds: access.student.guardians.flatMap((g) => (g.guardian.userId ? [g.guardian.userId] : [])),
      familyOfStudentIds: [access.student.id],
      relatedEntityType: "PtmSession",
      relatedEntityId: row.id,
      createdById: session.userId,
    });
  }
  revalidatePtm(sessionId);
  return { success: `${existing ? "Moved" : "Booked"} for ${displayTime(d.slotTime)}.` };
}

export async function cancelPtmBooking(bookingId: string): Promise<ActionResult> {
  const session = await assertAuthenticated();
  const booking = await prisma.ptmBooking.findFirst({ where: { id: bookingId, schoolId: session.schoolId ?? "" }, include: { session: true, student: true } });
  if (!booking) return { error: "Booking not found." };
  const access = await bookingAccess(session, booking.studentId);
  if (!access) return { error: "You can't change this booking." };
  if (booking.status !== "BOOKED") return { error: "This meeting has already been marked, so it can't be cancelled." };

  await prisma.$transaction(async (tx) => {
    await tx.ptmBooking.delete({ where: { id: booking.id } });
    await recordAudit(session, { action: "DELETE", entityType: "PtmBooking", entityId: booking.id, entityLabel: `${personLabel(booking.student)} · ${booking.session.title}`, before: booking }, tx);
  });
  revalidatePtm(booking.sessionId);
  return { success: "Booking cancelled." };
}

/** The class teacher's record of the meeting: whether the family came, and notes shared with them. */
export async function savePtmOutcome(bookingId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertAuthenticated();
  const parsed = ptmNoteSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const booking = await prisma.ptmBooking.findFirst({ where: { id: bookingId, schoolId: session.schoolId ?? "" }, include: { session: true, student: true } });
  if (!booking) return { error: "Booking not found." };
  const isTeacher = roleCan(session, "ptm.conduct") && booking.staffId === session.staffId;
  if (!isTeacher && !roleCan(session, "ptm.manage")) return { error: "Only the class teacher can record this meeting." };
  if (parsed.data.status && parsed.data.status !== "BOOKED" && booking.session.date > schoolToday()) {
    return { error: "You can mark attendance on or after the meeting day." };
  }

  const data = {
    status: parsed.data.status ?? booking.status,
    teacherNote: parsed.data.teacherNote !== undefined ? blank(parsed.data.teacherNote) : booking.teacherNote,
  };
  await prisma.$transaction(async (tx) => {
    const updated = await tx.ptmBooking.update({ where: { id: booking.id }, data });
    await recordAudit(session, { action: "UPDATE", entityType: "PtmBooking", entityId: booking.id, entityLabel: `${personLabel(booking.student)} · ${booking.session.title}`, before: booking, after: updated }, tx);
  });
  revalidatePtm(booking.sessionId);
  return { success: "Saved." };
}

export async function markPtmAttendance(bookingId: string, status: "ATTENDED" | "NO_SHOW" | "BOOKED"): Promise<ActionResult> {
  return savePtmOutcome(bookingId, { status });
}
