"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { recordAudit } from "@/lib/audit";
import { notifyUsers } from "@/lib/notifications";
import { eventSchema } from "@/lib/validations/calendar";
import { parseDay, dayRange } from "@/lib/school-day";
import type { ActionResult } from "./auth";

type FormValues = Record<string, string>;

const blank = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

async function eventData(schoolId: string, values: FormValues) {
  const parsed = eventSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." } as const;
  const d = parsed.data;
  const startDate = parseDay(d.startDate);
  const endDate = parseDay(d.endDate || d.startDate);
  if (!startDate || !endDate) return { error: "Enter real dates." } as const;

  const wanted = (d.classIds ?? "").split(",").filter(Boolean);
  const classIds = wanted.length
    ? (await prisma.schoolClass.findMany({ where: { schoolId, id: { in: wanted } }, select: { id: true } })).map((c) => c.id)
    : [];
  return {
    data: {
      title: d.title,
      type: d.type,
      audience: d.audience,
      startDate,
      endDate,
      startTime: blank(d.startTime),
      endTime: blank(d.endTime),
      location: blank(d.location),
      description: blank(d.description),
      classIds,
    },
    notify: d.notify === "yes",
  } as const;
}

/** Everyone the event is for, so they hear about it in the app. */
async function audienceUserIds(schoolId: string, audience: "EVERYONE" | "STAFF" | "FAMILIES", classIds: string[]) {
  const ids: string[] = [];
  if (audience !== "FAMILIES") {
    const staff = await prisma.user.findMany({ where: { schoolId, isActive: true, staff: { isNot: null } }, select: { id: true } });
    ids.push(...staff.map((u) => u.id));
  }
  if (audience !== "STAFF") {
    const students = await prisma.student.findMany({
      where: { schoolId, status: "ACTIVE", ...(classIds.length ? { classId: { in: classIds } } : {}) },
      select: { userId: true, guardians: { select: { guardian: { select: { userId: true } } } } },
    });
    for (const s of students) {
      if (s.userId) ids.push(s.userId);
      for (const g of s.guardians) if (g.guardian.userId) ids.push(g.guardian.userId);
    }
  }
  return ids;
}

export async function createSchoolEvent(values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("calendar.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;
  const result = await eventData(schoolId, values);
  if ("error" in result) return { error: result.error };

  const event = await prisma.$transaction(async (tx) => {
    const event = await tx.schoolEvent.create({ data: { ...result.data, schoolId, createdById: session.userId } });
    await recordAudit(session, { action: "CREATE", entityType: "SchoolEvent", entityId: event.id, entityLabel: event.title, after: event }, tx);
    return event;
  });

  if (result.notify) {
    await notifyUsers({
      schoolId,
      category: "GENERAL",
      title: `On the calendar: ${event.title}`,
      body: `${dayRange(event.startDate, event.endDate)}${event.startTime ? ` · ${event.startTime}` : ""}${event.location ? ` · ${event.location}` : ""}`,
      userIds: (await audienceUserIds(schoolId, event.audience, event.classIds)).filter((id) => id !== session.userId),
      relatedEntityType: "SchoolEvent",
      relatedEntityId: event.id,
      createdById: session.userId,
    });
  }
  revalidatePath("/calendar");
  return { success: result.notify ? `"${event.title}" added and everyone it's for has been told.` : `"${event.title}" added to the calendar.` };
}

export async function updateSchoolEvent(eventId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("calendar.manage");
  if (!session.schoolId) return { error: "No school context." };
  const existing = await prisma.schoolEvent.findFirst({ where: { id: eventId, schoolId: session.schoolId } });
  if (!existing) return { error: "Event not found." };
  const result = await eventData(session.schoolId, values);
  if ("error" in result) return { error: result.error };

  await prisma.$transaction(async (tx) => {
    const updated = await tx.schoolEvent.update({ where: { id: existing.id }, data: result.data });
    await recordAudit(session, { action: "UPDATE", entityType: "SchoolEvent", entityId: existing.id, entityLabel: updated.title, before: existing, after: updated }, tx);
  });
  revalidatePath("/calendar");
  return { success: "Event updated." };
}

export async function deleteSchoolEvent(eventId: string): Promise<ActionResult> {
  const session = await assertPermission("calendar.manage");
  if (!session.schoolId) return { error: "No school context." };
  const existing = await prisma.schoolEvent.findFirst({ where: { id: eventId, schoolId: session.schoolId } });
  if (!existing) return { error: "Event not found." };

  await prisma.$transaction(async (tx) => {
    await tx.schoolEvent.delete({ where: { id: existing.id } });
    await recordAudit(session, { action: "DELETE", entityType: "SchoolEvent", entityId: existing.id, entityLabel: existing.title, before: existing }, tx);
  });
  revalidatePath("/calendar");
  return { success: `"${existing.title}" removed.` };
}
