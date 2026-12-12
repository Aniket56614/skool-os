"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { personLabel, recordAudit } from "@/lib/audit";
import { notifyUsers } from "@/lib/notifications";
import { OBSERVATION_CRITERIA, overallRating, type ObservationCriterion } from "@/lib/observations";
import { longDay, parseDay } from "@/lib/school-day";
import { acknowledgeObservationSchema, observationSchema } from "@/lib/validations/teaching";
import type { ActionResult } from "./auth";

type FormValues = Record<string, string>;
const blank = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

function revalidateObservations(id?: string) {
  revalidatePath("/observations");
  if (id) revalidatePath(`/observations/${id}`);
}

function ratingsFrom(values: FormValues) {
  const ratings: Partial<Record<ObservationCriterion, number>> = {};
  for (const c of OBSERVATION_CRITERIA) {
    const n = Number(values[c.key]);
    if (Number.isInteger(n) && n >= 1 && n <= 4) ratings[c.key] = n;
  }
  return ratings;
}

async function shareWithTeacher(observation: { id: string; schoolId: string; observedOn: Date; observerName: string }, teacherUserId: string, actorId: string) {
  await notifyUsers({
    schoolId: observation.schoolId,
    category: "GENERAL",
    title: "New classroom observation for you",
    body: `${observation.observerName} visited your class on ${longDay(observation.observedOn)}. Read the feedback and add your reflection.`,
    userIds: [teacherUserId],
    relatedEntityType: "ClassObservation",
    relatedEntityId: observation.id,
    createdById: actorId,
  });
}

export async function createObservation(values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("observations.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = observationSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const observedOn = parseDay(d.observedOn);
  if (!observedOn) return { error: "Enter a real date." };
  const staff = await prisma.staff.findFirst({ where: { id: d.staffId, schoolId: session.schoolId }, select: { id: true, userId: true, firstName: true, lastName: true } });
  if (!staff) return { error: "Teacher not found." };
  if (staff.id === session.staffId) return { error: "You can't record an observation of yourself." };
  const ratings = ratingsFrom(values);
  if (Object.keys(ratings).length === 0) return { error: "Rate at least one area." };
  const share = d.share === "true";

  const observation = await prisma.$transaction(async (tx) => {
    const row = await tx.classObservation.create({
      data: {
        schoolId: session.schoolId!,
        staffId: staff.id,
        observerId: session.userId,
        observerName: session.name || session.email,
        observedOn,
        classLabel: blank(d.classLabel),
        subjectName: blank(d.subjectName),
        ratings: ratings as Prisma.InputJsonObject,
        overall: overallRating(ratings),
        strengths: blank(d.strengths),
        improvements: blank(d.improvements),
        sharedAt: share ? new Date() : null,
      },
    });
    await recordAudit(session, { action: "CREATE", entityType: "ClassObservation", entityId: row.id, entityLabel: `${personLabel(staff)} · ${longDay(observedOn)}`, after: row }, tx);
    return row;
  });
  if (share) await shareWithTeacher(observation, staff.userId, session.userId);
  revalidateObservations();
  return { success: share ? `Observation saved and shared with ${staff.firstName}.` : "Observation saved. Share it when you're ready." };
}

export async function updateObservation(observationId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("observations.manage");
  const existing = await prisma.classObservation.findFirst({ where: { id: observationId, schoolId: session.schoolId ?? "" }, include: { staff: true } });
  if (!existing) return { error: "Observation not found." };
  if (existing.acknowledgedAt) return { error: "The teacher has already responded, so the observation is locked." };
  const parsed = observationSchema.safeParse({ ...values, staffId: existing.staffId });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const observedOn = parseDay(d.observedOn);
  if (!observedOn) return { error: "Enter a real date." };
  const ratings = ratingsFrom(values);
  if (Object.keys(ratings).length === 0) return { error: "Rate at least one area." };

  await prisma.$transaction(async (tx) => {
    const updated = await tx.classObservation.update({
      where: { id: existing.id },
      data: { observedOn, classLabel: blank(d.classLabel), subjectName: blank(d.subjectName), ratings: ratings as Prisma.InputJsonObject, overall: overallRating(ratings), strengths: blank(d.strengths), improvements: blank(d.improvements) },
    });
    await recordAudit(session, { action: "UPDATE", entityType: "ClassObservation", entityId: existing.id, entityLabel: `${personLabel(existing.staff)} · ${longDay(observedOn)}`, before: existing, after: updated }, tx);
  });
  revalidateObservations(existing.id);
  return { success: "Observation updated." };
}

export async function shareObservation(observationId: string): Promise<ActionResult> {
  const session = await assertPermission("observations.manage");
  const existing = await prisma.classObservation.findFirst({ where: { id: observationId, schoolId: session.schoolId ?? "" }, include: { staff: true } });
  if (!existing) return { error: "Observation not found." };
  if (existing.sharedAt) return { error: "Already shared." };
  const updated = await prisma.$transaction(async (tx) => {
    const updated = await tx.classObservation.update({ where: { id: existing.id }, data: { sharedAt: new Date() } });
    await recordAudit(session, { action: "UPDATE", entityType: "ClassObservation", entityId: existing.id, entityLabel: personLabel(existing.staff), before: existing, after: updated, description: "Shared with the teacher" }, tx);
    return updated;
  });
  await shareWithTeacher(updated, existing.staff.userId, session.userId);
  revalidateObservations(existing.id);
  return { success: `Shared with ${existing.staff.firstName}.` };
}

export async function deleteObservation(observationId: string): Promise<ActionResult> {
  const session = await assertPermission("observations.manage");
  const existing = await prisma.classObservation.findFirst({ where: { id: observationId, schoolId: session.schoolId ?? "" }, include: { staff: true } });
  if (!existing) return { error: "Observation not found." };
  await prisma.$transaction(async (tx) => {
    await tx.classObservation.delete({ where: { id: existing.id } });
    await recordAudit(session, { action: "DELETE", entityType: "ClassObservation", entityId: existing.id, entityLabel: personLabel(existing.staff), before: existing }, tx);
  });
  revalidateObservations();
  return { success: "Observation deleted." };
}

/** The observed teacher confirms they've read the feedback, with an optional reflection. */
export async function acknowledgeObservation(observationId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("observations.viewOwn");
  const existing = await prisma.classObservation.findFirst({ where: { id: observationId, schoolId: session.schoolId ?? "", staffId: session.staffId ?? "", sharedAt: { not: null } } });
  if (!existing) return { error: "Observation not found." };
  const parsed = acknowledgeObservationSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  await prisma.$transaction(async (tx) => {
    const updated = await tx.classObservation.update({ where: { id: existing.id }, data: { acknowledgedAt: existing.acknowledgedAt ?? new Date(), teacherComment: blank(parsed.data.teacherComment) } });
    await recordAudit(session, { action: "UPDATE", entityType: "ClassObservation", entityId: existing.id, before: existing, after: updated, description: "Teacher responded" }, tx);
  });
  await notifyUsers({
    schoolId: existing.schoolId,
    category: "GENERAL",
    title: `${session.name || "A teacher"} responded to your observation`,
    body: parsed.data.teacherComment ? `"${parsed.data.teacherComment}"` : "They've read the feedback.",
    userIds: [existing.observerId],
    relatedEntityType: "ClassObservation",
    relatedEntityId: existing.id,
    createdById: session.userId,
  });
  revalidateObservations(existing.id);
  return { success: "Thanks, your response has been saved." };
}
