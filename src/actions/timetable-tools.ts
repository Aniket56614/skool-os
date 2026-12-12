"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import type { Prisma, TimetableSlot } from "@prisma/client";
import { recordAudit, type AuditChange } from "@/lib/audit";
import { teachingStaffWhere } from "@/lib/teaching-staff";
import { generateTimetable } from "@/lib/timetable/generate";
import {
  autoFillSchema,
  clearSectionSchema,
  copyDaySchema,
  copySectionSchema,
  saveSectionPlanSchema,
  type AutoFillInput,
  type ClearSectionInput,
  type CopyDayInput,
  type CopySectionInput,
  type SaveSectionPlanInput,
} from "@/lib/validations/timetable";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export type ToolResult = { error?: string; success?: string; skipped?: string[] };

type Ctx = { session: Awaited<ReturnType<typeof assertPermission>>; schoolId: string; academicYearId: string };

async function context(): Promise<Ctx | { error: string }> {
  const session = await assertPermission("timetable.manage");
  if (!session.schoolId) return { error: "No school context." };
  const school = await prisma.school.findUnique({ where: { id: session.schoolId }, select: { currentAcademicYearId: true } });
  if (!school?.currentAcademicYearId) return { error: "Set a current academic year in School Setup first." };
  return { session, schoolId: session.schoolId, academicYearId: school.currentAcademicYearId };
}

function revalidate() {
  revalidatePath("/timetable");
  revalidatePath("/timetable/teacher");
  revalidatePath("/timetable/rooms");
  revalidatePath("/timetable/load");
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

type SlotWithNames = TimetableSlot & {
  section: { name: string; class: { name: string } };
  period: { name: string };
};
const slotInclude = { section: { include: { class: true } }, period: true } as const;
const slotLabel = (s: SlotWithNames) => `${s.section.class.name}-${s.section.name}, ${DAY_NAMES[s.dayOfWeek]} ${s.period.name}`;

const deleted = (slots: SlotWithNames[], description: string): AuditChange[] =>
  slots.map((s) => ({ action: "DELETE", entityType: "TimetableSlot", entityId: s.id, entityLabel: slotLabel(s), before: s, description }));
const created = (slots: SlotWithNames[], description: string): AuditChange[] =>
  slots.map((s) => ({ action: "CREATE", entityType: "TimetableSlot", entityId: s.id, entityLabel: slotLabel(s), after: s, description }));

/** Who's busy where this year, from every section except the ones listed. */
async function busyMaps(ctx: Ctx, exceptSectionIds: string[]) {
  const slots = await prisma.timetableSlot.findMany({
    where: { schoolId: ctx.schoolId, academicYearId: ctx.academicYearId, sectionId: { notIn: exceptSectionIds } },
    include: { section: { include: { class: true } } },
  });
  const staff = new Map<string, string>();
  const room = new Map<string, string>();
  for (const s of slots) {
    const where = `${s.section.class.name}-${s.section.name}`;
    staff.set(`${s.staffId}|${s.dayOfWeek}|${s.periodId}`, where);
    if (s.roomId) room.set(`${s.roomId}|${s.dayOfWeek}|${s.periodId}`, where);
  }
  return { staff, room };
}

// --- Teaching plan ---------------------------------------------------------------------------

export async function saveSectionPlan(input: SaveSectionPlanInput): Promise<ToolResult> {
  const ctx = await context();
  if ("error" in ctx) return ctx;
  const parsed = saveSectionPlanSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid plan." };
  const { sectionId, rows } = parsed.data;

  const section = await prisma.section.findFirst({ where: { id: sectionId, schoolId: ctx.schoolId }, include: { class: true } });
  if (!section) return { error: "Section not found." };
  const label = `${section.class.name}-${section.name}`;

  const subjectIds = rows.map((r) => r.subjectId);
  const staffIds = [...new Set(rows.map((r) => r.staffId).filter((id): id is string => !!id))];
  const [subjects, staff, periods, school] = await Promise.all([
    prisma.subject.findMany({ where: { schoolId: ctx.schoolId, id: { in: subjectIds } } }),
    prisma.staff.findMany({ where: { schoolId: ctx.schoolId, id: { in: staffIds }, ...teachingStaffWhere } }),
    prisma.timetablePeriod.count({ where: { schoolId: ctx.schoolId, isBreak: false } }),
    prisma.school.findUnique({ where: { id: ctx.schoolId }, select: { workingDays: true } }),
  ]);
  if (subjects.length !== subjectIds.length) return { error: "One of the subjects wasn't found." };
  if (staff.length !== staffIds.length) return { error: "Only teaching staff can be put in the plan." };

  const total = rows.reduce((n, r) => n + r.periodsPerWeek, 0);
  const capacity = periods * (school?.workingDays.length ?? 6);
  if (capacity > 0 && total > capacity) {
    return { error: `The plan needs ${total} periods but the week only has ${capacity}. Reduce some subjects.` };
  }

  const existing = await prisma.sectionSubjectPlan.findMany({ where: { sectionId, academicYearId: ctx.academicYearId } });
  const subjectName = new Map(subjects.map((s) => [s.id, s.name]));
  const changes: AuditChange[] = [];

  await prisma.$transaction(async (tx) => {
    for (const old of existing.filter((e) => !subjectIds.includes(e.subjectId))) {
      await tx.sectionSubjectPlan.delete({ where: { id: old.id } });
      changes.push({ action: "DELETE", entityType: "SectionSubjectPlan", entityId: old.id, entityLabel: `${label} ${subjectName.get(old.subjectId) ?? "subject"}`, before: old });
    }
    for (const row of rows) {
      const old = existing.find((e) => e.subjectId === row.subjectId);
      const entityLabel = `${label} ${subjectName.get(row.subjectId)}`;
      if (!old) {
        const plan = await tx.sectionSubjectPlan.create({
          data: { schoolId: ctx.schoolId, sectionId, subjectId: row.subjectId, staffId: row.staffId, periodsPerWeek: row.periodsPerWeek, academicYearId: ctx.academicYearId },
        });
        changes.push({ action: "CREATE", entityType: "SectionSubjectPlan", entityId: plan.id, entityLabel, after: plan });
      } else if (old.staffId !== row.staffId || old.periodsPerWeek !== row.periodsPerWeek) {
        const plan = await tx.sectionSubjectPlan.update({ where: { id: old.id }, data: { staffId: row.staffId, periodsPerWeek: row.periodsPerWeek } });
        changes.push({ action: "UPDATE", entityType: "SectionSubjectPlan", entityId: plan.id, entityLabel, before: old, after: plan });
      }
    }
    await recordAudit(ctx.session, changes, tx);
  });

  revalidate();
  return { success: changes.length > 0 ? `Plan saved for ${label}.` : "No changes to save." };
}

// --- Copy & clear ----------------------------------------------------------------------------

export async function copyDay(input: CopyDayInput): Promise<ToolResult> {
  const ctx = await context();
  if ("error" in ctx) return ctx;
  const parsed = copyDaySchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { sectionId, fromDay } = parsed.data;
  const toDays = parsed.data.toDays.filter((d) => d !== fromDay);
  if (toDays.length === 0) return { error: "Pick a different day to copy to." };

  const where = { schoolId: ctx.schoolId, sectionId, academicYearId: ctx.academicYearId };
  const source = await prisma.timetableSlot.findMany({ where: { ...where, dayOfWeek: fromDay }, include: slotInclude });
  if (source.length === 0) return { error: `${DAY_NAMES[fromDay]} is empty. Fill it first, then copy.` };

  const busy = await busyMaps(ctx, [sectionId]);
  const skipped: string[] = [];
  const description = `Copied from ${DAY_NAMES[fromDay]}`;

  await prisma.$transaction(async (tx) => {
    const replaced = await tx.timetableSlot.findMany({ where: { ...where, dayOfWeek: { in: toDays } }, include: slotInclude });
    await tx.timetableSlot.deleteMany({ where: { id: { in: replaced.map((s) => s.id) } } });

    const made: SlotWithNames[] = [];
    for (const day of toDays) {
      for (const s of source) {
        const clash = busy.staff.get(`${s.staffId}|${day}|${s.periodId}`);
        if (clash) {
          skipped.push(`${DAY_NAMES[day]} ${s.period.name}: teacher is with ${clash}`);
          continue;
        }
        const roomClash = s.roomId ? busy.room.get(`${s.roomId}|${day}|${s.periodId}`) : undefined;
        made.push(
          await tx.timetableSlot.create({
            data: { schoolId: ctx.schoolId, sectionId, academicYearId: ctx.academicYearId, dayOfWeek: day, periodId: s.periodId, subjectId: s.subjectId, staffId: s.staffId, roomId: roomClash ? null : s.roomId },
            include: slotInclude,
          })
        );
      }
    }
    await recordAudit(ctx.session, [...deleted(replaced, `Replaced by copy of ${DAY_NAMES[fromDay]}`), ...created(made, description)], tx);
  });

  revalidate();
  const copied = source.length * toDays.length - skipped.length;
  return { success: `Copied ${plural(copied, "period")} to ${toDays.map((d) => DAY_NAMES[d]).join(", ")}.`, skipped };
}

export async function copySection(input: CopySectionInput): Promise<ToolResult> {
  const ctx = await context();
  if ("error" in ctx) return ctx;
  const parsed = copySectionSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid input." };
  const { fromSectionId, toSectionId } = parsed.data;
  if (fromSectionId === toSectionId) return { error: "Pick a different section to copy from." };

  const [from, to] = await Promise.all([
    prisma.section.findFirst({ where: { id: fromSectionId, schoolId: ctx.schoolId }, include: { class: true } }),
    prisma.section.findFirst({ where: { id: toSectionId, schoolId: ctx.schoolId }, include: { class: true } }),
  ]);
  if (!from || !to) return { error: "Section not found." };
  const fromLabel = `${from.class.name}-${from.name}`;

  const yearWhere = { schoolId: ctx.schoolId, academicYearId: ctx.academicYearId };
  const [source, targetPlan] = await Promise.all([
    prisma.timetableSlot.findMany({ where: { ...yearWhere, sectionId: fromSectionId }, include: { ...slotInclude, staff: true } }),
    prisma.sectionSubjectPlan.findMany({ where: { sectionId: toSectionId, academicYearId: ctx.academicYearId } }),
  ]);
  if (source.length === 0) return { error: `${fromLabel} has no timetable yet.` };

  // This section's own teacher for each subject (from its plan); otherwise the same teacher.
  const teacherFor = new Map(targetPlan.filter((p) => p.staffId).map((p) => [p.subjectId, p.staffId!]));
  const busy = await busyMaps(ctx, [toSectionId]);
  const skipped: string[] = [];

  await prisma.$transaction(async (tx) => {
    const replaced = await tx.timetableSlot.findMany({ where: { ...yearWhere, sectionId: toSectionId }, include: slotInclude });
    await tx.timetableSlot.deleteMany({ where: { id: { in: replaced.map((s) => s.id) } } });

    const made: SlotWithNames[] = [];
    for (const s of source) {
      const staffId = teacherFor.get(s.subjectId) ?? s.staffId;
      const clash = busy.staff.get(`${staffId}|${s.dayOfWeek}|${s.periodId}`);
      if (clash) {
        skipped.push(`${DAY_NAMES[s.dayOfWeek]} ${s.period.name}: teacher is with ${clash}`);
        continue;
      }
      made.push(
        await tx.timetableSlot.create({
          data: { ...yearWhere, sectionId: toSectionId, dayOfWeek: s.dayOfWeek, periodId: s.periodId, subjectId: s.subjectId, staffId, roomId: null },
          include: slotInclude,
        })
      );
      busy.staff.set(`${staffId}|${s.dayOfWeek}|${s.periodId}`, `${to.class.name}-${to.name}`);
    }
    await recordAudit(ctx.session, [...deleted(replaced, `Replaced by copy of ${fromLabel}`), ...created(made, `Copied from ${fromLabel}`)], tx);
  });

  revalidate();
  return { success: `Copied ${plural(source.length - skipped.length, "period")} from ${fromLabel}.`, skipped };
}

export async function clearSection(input: ClearSectionInput): Promise<ToolResult> {
  const ctx = await context();
  if ("error" in ctx) return ctx;
  const parsed = clearSectionSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid input." };
  const { sectionId, day } = parsed.data;

  const where: Prisma.TimetableSlotWhereInput = {
    schoolId: ctx.schoolId,
    sectionId,
    academicYearId: ctx.academicYearId,
    ...(day !== undefined ? { dayOfWeek: day } : {}),
  };
  await prisma.$transaction(async (tx) => {
    const slots = await tx.timetableSlot.findMany({ where, include: slotInclude });
    await tx.timetableSlot.deleteMany({ where: { id: { in: slots.map((s) => s.id) } } });
    await recordAudit(ctx.session, deleted(slots, day !== undefined ? `Cleared ${DAY_NAMES[day]}` : "Cleared the week"), tx);
  });

  revalidate();
  return { success: day !== undefined ? `${DAY_NAMES[day]} cleared.` : "Week cleared." };
}

// --- Auto-fill -------------------------------------------------------------------------------

export async function autoFill(input: AutoFillInput): Promise<ToolResult & { placed?: number }> {
  const ctx = await context();
  if ("error" in ctx) return ctx;
  const parsed = autoFillSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid input." };
  const { mode } = parsed.data;

  const [plans, periods, school] = await Promise.all([
    prisma.sectionSubjectPlan.findMany({
      where: {
        schoolId: ctx.schoolId,
        academicYearId: ctx.academicYearId,
        ...(parsed.data.sectionIds.length > 0 ? { sectionId: { in: parsed.data.sectionIds } } : {}),
      },
      include: { subject: true, section: { include: { class: true } } },
    }),
    prisma.timetablePeriod.findMany({ where: { schoolId: ctx.schoolId, isBreak: false }, orderBy: { order: "asc" } }),
    prisma.school.findUnique({ where: { id: ctx.schoolId }, select: { workingDays: true } }),
  ]);
  if (periods.length === 0) return { error: "Set up periods first (Rooms & Periods)." };
  if (plans.length === 0) return { error: "Add a teaching plan first: which subjects, teachers and periods per week." };

  const sectionIds = [...new Set(plans.map((p) => p.sectionId))];
  const days = school?.workingDays ?? [1, 2, 3, 4, 5, 6];
  const yearWhere = { schoolId: ctx.schoolId, academicYearId: ctx.academicYearId };

  const result = await prisma.$transaction(
    async (tx) => {
      const removed =
        mode === "replace" ? await tx.timetableSlot.findMany({ where: { ...yearWhere, sectionId: { in: sectionIds } }, include: slotInclude }) : [];
      if (removed.length > 0) await tx.timetableSlot.deleteMany({ where: { id: { in: removed.map((s) => s.id) } } });

      const existing = await tx.timetableSlot.findMany({ where: { ...yearWhere, dayOfWeek: { in: days } } });
      const generated = generateTimetable({
        days,
        periodIds: periods.map((p) => p.id),
        sections: sectionIds.map((sectionId) => ({
          sectionId,
          plan: plans.filter((p) => p.sectionId === sectionId).map((p) => ({ subjectId: p.subjectId, staffId: p.staffId, periodsPerWeek: p.periodsPerWeek })),
        })),
        existing: existing.map((s) => ({ sectionId: s.sectionId, day: s.dayOfWeek, periodId: s.periodId, subjectId: s.subjectId, staffId: s.staffId })),
      });

      // One bulk insert (a whole school can be over a thousand periods); ids are set here so the
      // new rows can be read back for the audit log.
      const rows = generated.placed.map((s) => ({
        id: crypto.randomUUID(),
        ...yearWhere,
        sectionId: s.sectionId,
        dayOfWeek: s.day,
        periodId: s.periodId,
        subjectId: s.subjectId,
        staffId: s.staffId,
      }));
      await tx.timetableSlot.createMany({ data: rows });
      const made = await tx.timetableSlot.findMany({ where: { id: { in: rows.map((r) => r.id) } }, include: slotInclude });
      await recordAudit(ctx.session, [...deleted(removed, "Cleared for auto-fill"), ...created(made, "Auto-filled from the teaching plan")], tx);
      return generated;
    },
    { timeout: 60_000 }
  );

  revalidate();
  const nameOf = (sectionId: string, subjectId: string) => {
    const p = plans.find((x) => x.sectionId === sectionId && x.subjectId === subjectId);
    return p ? `${p.section.class.name}-${p.section.name} ${p.subject.name}` : "A subject";
  };
  return {
    placed: result.placed.length,
    success: `Placed ${plural(result.placed.length, "period")} across ${plural(sectionIds.length, "section")}.`,
    skipped: result.unplaced.map((u) => `${nameOf(u.sectionId, u.subjectId)}: ${plural(u.missing, "period")} not placed (${u.reason.toLowerCase()})`),
  };
}
