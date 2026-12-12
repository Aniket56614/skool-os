"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import type { SessionPayload } from "@/lib/auth/session";
import { recordAudit } from "@/lib/audit";
import { notifyUsers } from "@/lib/notifications";
import { coverDay } from "@/lib/substitutions";
import { displayTime, longDay, parseDay, schoolToday } from "@/lib/school-day";
import type { ActionResult } from "./auth";

function revalidateCover() {
  revalidatePath("/timetable/substitutions");
  revalidatePath("/dashboard");
}

async function tellSubstitute(session: SessionPayload, staffUserIds: Map<string, string>, assigned: { staffId: string; text: string }[], date: Date) {
  const byStaff = new Map<string, string[]>();
  for (const a of assigned) byStaff.set(a.staffId, [...(byStaff.get(a.staffId) ?? []), a.text]);
  for (const [staffId, lines] of byStaff) {
    const userId = staffUserIds.get(staffId);
    if (!userId) continue;
    await notifyUsers({
      schoolId: session.schoolId!,
      category: "GENERAL",
      title: `Cover period${lines.length === 1 ? "" : "s"} on ${longDay(date)}`,
      body: lines.join("\n"),
      userIds: [userId],
      relatedEntityType: "Substitution",
      createdById: session.userId,
    });
  }
}

export async function assignSubstitute(dateKey: string, slotId: string, substituteStaffId: string): Promise<ActionResult> {
  const session = await assertPermission("timetable.manage");
  if (!session.schoolId) return { error: "No school context." };
  const date = parseDay(dateKey);
  if (!date) return { error: "Pick a real date." };
  if (date < schoolToday()) return { error: "You can't arrange cover for a day that has passed." };

  const day = await coverDay(session.schoolId, date);
  const slot = day.slots.find((s) => s.slotId === slotId);
  if (!slot) return { error: "That period no longer needs cover. Refresh the page." };
  if (slot.substitution?.staffId === substituteStaffId) return { success: "Already assigned." };
  if (!slot.candidates.some((c) => c.staffId === substituteStaffId)) return { error: "That teacher isn't free in this period." };

  const sub = await prisma.staff.findUnique({ where: { id: substituteStaffId }, select: { userId: true, firstName: true, lastName: true } });
  try {
    await prisma.$transaction(async (tx) => {
      if (slot.substitution) {
        const old = await tx.substitution.delete({ where: { id: slot.substitution.id } });
        await recordAudit(session, { action: "DELETE", entityType: "Substitution", entityId: old.id, entityLabel: `${slot.classLabel} ${slot.periodName} · ${longDay(date)}`, before: old }, tx);
      }
      const row = await tx.substitution.create({
        data: { schoolId: session.schoolId!, date, slotId, periodId: slot.periodId, absentStaffId: slot.absentStaffId, substituteStaffId, createdById: session.userId },
      });
      await recordAudit(session, { action: "CREATE", entityType: "Substitution", entityId: row.id, entityLabel: `${slot.classLabel} ${slot.periodName} · ${longDay(date)}`, after: row }, tx);
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { error: "Someone else just arranged this. Refresh the page." };
    throw err;
  }
  if (sub) {
    await tellSubstitute(session, new Map([[substituteStaffId, sub.userId]]), [{ staffId: substituteStaffId, text: `${slot.periodName} (${displayTime(slot.startTime)}): ${slot.classLabel} ${slot.subjectName}, for ${slot.absentName}` }], date);
  }
  revalidateCover();
  return { success: `${sub ? `${sub.firstName} ${sub.lastName}` : "Teacher"} will cover ${slot.classLabel} in ${slot.periodName}.` };
}

export async function removeSubstitution(substitutionId: string): Promise<ActionResult> {
  const session = await assertPermission("timetable.manage");
  const row = await prisma.substitution.findFirst({ where: { id: substitutionId, schoolId: session.schoolId ?? "" } });
  if (!row) return { error: "Not found." };
  await prisma.$transaction(async (tx) => {
    await tx.substitution.delete({ where: { id: row.id } });
    await recordAudit(session, { action: "DELETE", entityType: "Substitution", entityId: row.id, entityLabel: longDay(row.date), before: row }, tx);
  });
  revalidateCover();
  return { success: "Cover removed." };
}

/** Fills every uncovered period with its best-ranked free teacher, re-ranking as loads change. */
export async function autoAssignSubstitutes(dateKey: string): Promise<ActionResult> {
  const session = await assertPermission("timetable.manage");
  if (!session.schoolId) return { error: "No school context." };
  const date = parseDay(dateKey);
  if (!date) return { error: "Pick a real date." };
  if (date < schoolToday()) return { error: "You can't arrange cover for a day that has passed." };

  const day = await coverDay(session.schoolId, date);
  const open = day.slots.filter((s) => !s.substitution);
  if (open.length === 0) return { success: "Every period is already covered." };

  const extraLoad = new Map<string, number>();
  const taken = new Set<string>();
  const picks: { slot: (typeof open)[number]; staffId: string }[] = [];
  for (const slot of open) {
    // Candidates arrive ranked; nudge down anyone this run already gave a cover to.
    const free = slot.candidates.filter((c) => !taken.has(`${c.staffId}:${slot.periodId}`));
    const pick = free
      .map((c, i) => ({ c, score: i + (extraLoad.get(c.staffId) ?? 0) * 3 }))
      .sort((a, b) => a.score - b.score)[0]?.c;
    if (!pick) continue;
    picks.push({ slot, staffId: pick.staffId });
    taken.add(`${pick.staffId}:${slot.periodId}`);
    extraLoad.set(pick.staffId, (extraLoad.get(pick.staffId) ?? 0) + 1);
  }
  if (picks.length === 0) return { error: "No free teachers for the uncovered periods." };

  const staff = await prisma.staff.findMany({ where: { id: { in: [...new Set(picks.map((p) => p.staffId))] } }, select: { id: true, userId: true } });
  try {
    await prisma.$transaction(async (tx) => {
      for (const p of picks) {
        const row = await tx.substitution.create({
          data: { schoolId: session.schoolId!, date, slotId: p.slot.slotId, periodId: p.slot.periodId, absentStaffId: p.slot.absentStaffId, substituteStaffId: p.staffId, createdById: session.userId },
        });
        await recordAudit(session, { action: "CREATE", entityType: "Substitution", entityId: row.id, entityLabel: `${p.slot.classLabel} ${p.slot.periodName} · ${longDay(date)}`, after: row, description: "Auto-assigned" }, tx);
      }
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { error: "Cover changed while assigning. Refresh and try again." };
    throw err;
  }
  await tellSubstitute(
    session,
    new Map(staff.map((s) => [s.id, s.userId])),
    picks.map((p) => ({ staffId: p.staffId, text: `${p.slot.periodName} (${displayTime(p.slot.startTime)}): ${p.slot.classLabel} ${p.slot.subjectName}, for ${p.slot.absentName}` })),
    date
  );
  revalidateCover();
  const left = open.length - picks.length;
  return { success: `Assigned ${picks.length} period${picks.length === 1 ? "" : "s"}${left ? `; ${left} still need someone (no one free)` : ""}. Teachers have been notified.` };
}
