"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import { recordAudit, type AuditChange } from "@/lib/audit";
import { loadTimetableRefs } from "@/lib/timetable/refs";
import { parseTimetableSheets, sectionLabel, type ParsedSlot, type Problem, type TtRefs } from "@/lib/timetable/sheet";
import { timetableImportSchema, type TimetableImportInput } from "@/lib/validations/timetable";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export type ImportSectionSummary = {
  sectionId: string;
  label: string;
  sheet: string;
  /** Periods that will be (or were) added. */
  periods: number;
  /** Existing periods removed first (replace mode). */
  replacing: number;
  errors: number;
};

export type TimetableImportPreview = {
  error?: string;
  sections: ImportSectionSummary[];
  problems: Problem[];
};

export type TimetableImportResult = TimetableImportPreview & { success?: string; planRows?: number };

type Ready = { sectionId: string; slot: ParsedSlot };

/** Parses the sheets and checks them against what's already in the timetable. */
async function analyze(schoolId: string, academicYearId: string, input: TimetableImportInput) {
  const refs: TtRefs = await loadTimetableRefs(schoolId, academicYearId);
  if (refs.periods.length === 0) return { error: "Set up periods first (Rooms & Periods)." } as const;

  const parsed = parseTimetableSheets(input.sheets, refs);
  const problems = [...parsed.problems];
  const fileSectionIds = new Set(parsed.sections.map((s) => s.sectionId));

  const existing = await prisma.timetableSlot.findMany({
    where: { schoolId, academicYearId },
    select: { id: true, sectionId: true, dayOfWeek: true, periodId: true, staffId: true, roomId: true },
  });
  // What stays after the import: everything outside the file, plus (fill mode) the file's own sections.
  const kept = existing.filter((s) => input.mode === "fill" || !fileSectionIds.has(s.sectionId));
  const label = new Map(refs.sections.map((s) => [s.id, sectionLabel(s)]));
  const teacherBusy = new Map(kept.map((s) => [`${s.staffId}|${s.dayOfWeek}|${s.periodId}`, s.sectionId]));
  const roomBusy = new Map(kept.filter((s) => s.roomId).map((s) => [`${s.roomId}|${s.dayOfWeek}|${s.periodId}`, s.sectionId]));
  const occupied = new Set(kept.map((s) => `${s.sectionId}|${s.dayOfWeek}|${s.periodId}`));
  const periodName = new Map(refs.periods.map((p) => [p.id, p.name]));

  const ready: Ready[] = [];
  const summaries: ImportSectionSummary[] = [];
  for (const section of parsed.sections) {
    const sectionLabelText = label.get(section.sectionId) ?? "";
    let count = 0;
    for (const slot of section.slots) {
      const at = `${slot.day}|${slot.periodId}`;
      const where = `${DAY_NAMES[slot.day]} ${periodName.get(slot.periodId)}`;
      if (occupied.has(`${section.sectionId}|${at}`)) {
        problems.push({ sheet: section.sheet, cell: slot.cell, message: `${where} already has a period; kept the existing one.`, level: "warning" });
        continue;
      }
      const busyIn = teacherBusy.get(`${slot.staffId}|${at}`);
      if (busyIn && busyIn !== section.sectionId) {
        problems.push({ sheet: section.sheet, cell: slot.cell, message: `Teacher already teaches ${label.get(busyIn)} on ${where}.`, level: "error" });
        continue;
      }
      let roomId = slot.roomId;
      const roomIn = roomId ? roomBusy.get(`${roomId}|${at}`) : undefined;
      if (roomIn && roomIn !== section.sectionId) {
        problems.push({ sheet: section.sheet, cell: slot.cell, message: `Room is already used by ${label.get(roomIn)} on ${where}; imported without a room.`, level: "warning" });
        roomId = null;
      }
      ready.push({ sectionId: section.sectionId, slot: { ...slot, roomId } });
      count++;
    }
    summaries.push({
      sectionId: section.sectionId,
      label: sectionLabelText,
      sheet: section.sheet,
      periods: count,
      replacing: input.mode === "replace" ? existing.filter((s) => s.sectionId === section.sectionId).length : 0,
      errors: problems.filter((p) => p.sheet === section.sheet && p.level === "error").length,
    });
  }

  if (parsed.sections.length === 0 && !problems.some((p) => p.level === "error")) {
    problems.push({ sheet: "", message: "No section timetables found. Use the template: one sheet per section, days across the top.", level: "error" });
  }
  return { refs, ready, problems, summaries, fileSectionIds };
}

async function context() {
  const session = await assertPermission("timetable.manage");
  if (!session.schoolId) return { error: "No school context." } as const;
  const school = await prisma.school.findUnique({ where: { id: session.schoolId }, select: { currentAcademicYearId: true } });
  if (!school?.currentAcademicYearId) return { error: "Set a current academic year in School Setup first." } as const;
  return { session, schoolId: session.schoolId, academicYearId: school.currentAcademicYearId };
}

/** Checks the file without changing anything. */
export async function previewTimetableImport(input: TimetableImportInput): Promise<TimetableImportPreview> {
  const ctx = await context();
  if ("error" in ctx) return { error: ctx.error, sections: [], problems: [] };
  const parsed = timetableImportSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Couldn't read the file.", sections: [], problems: [] };

  const result = await analyze(ctx.schoolId, ctx.academicYearId, parsed.data);
  if ("error" in result) return { error: result.error, sections: [], problems: [] };
  return { sections: result.summaries, problems: result.problems };
}

/**
 * Imports the file: (replace mode) clears the sections it contains, adds every valid period,
 * and fills in each section's teaching plan from what was imported where it has none yet.
 */
export async function importTimetable(input: TimetableImportInput): Promise<TimetableImportResult> {
  const ctx = await context();
  if ("error" in ctx) return { error: ctx.error, sections: [], problems: [] };
  const parsed = timetableImportSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Couldn't read the file.", sections: [], problems: [] };

  const result = await analyze(ctx.schoolId, ctx.academicYearId, parsed.data);
  if ("error" in result) return { error: result.error, sections: [], problems: [] };
  const { ready, refs, fileSectionIds } = result;
  if (ready.length === 0) return { error: "Nothing to import: fix the problems listed and try again.", sections: result.summaries, problems: result.problems };

  const yearWhere = { schoolId: ctx.schoolId, academicYearId: ctx.academicYearId };
  const sectionIds = [...fileSectionIds];
  const slotInclude = { section: { include: { class: true } }, period: true } as const;
  const labelOf = (s: { section: { name: string; class: { name: string } }; period: { name: string }; dayOfWeek: number }) =>
    `${s.section.class.name}-${s.section.name}, ${DAY_NAMES[s.dayOfWeek]} ${s.period.name}`;

  const planRows = await prisma.$transaction(
    async (tx) => {
      const changes: AuditChange[] = [];

      if (parsed.data.mode === "replace") {
        const removed = await tx.timetableSlot.findMany({ where: { ...yearWhere, sectionId: { in: sectionIds } }, include: slotInclude });
        await tx.timetableSlot.deleteMany({ where: { id: { in: removed.map((s) => s.id) } } });
        changes.push(...removed.map((s): AuditChange => ({ action: "DELETE", entityType: "TimetableSlot", entityId: s.id, entityLabel: labelOf(s), before: s, description: "Replaced by timetable import" })));
      }

      const rows = ready.map(({ sectionId, slot }) => ({
        id: crypto.randomUUID(),
        ...yearWhere,
        sectionId,
        dayOfWeek: slot.day,
        periodId: slot.periodId,
        subjectId: slot.subjectId,
        staffId: slot.staffId,
        roomId: slot.roomId,
      }));
      await tx.timetableSlot.createMany({ data: rows });
      const made = await tx.timetableSlot.findMany({ where: { id: { in: rows.map((r) => r.id) } }, include: slotInclude });
      changes.push(...made.map((s): AuditChange => ({ action: "CREATE", entityType: "TimetableSlot", entityId: s.id, entityLabel: labelOf(s), after: s, description: "Imported from spreadsheet" })));

      // Teaching plan from the imported timetable: periods per subject and its usual teacher.
      const finalSlots = await tx.timetableSlot.findMany({ where: { ...yearWhere, sectionId: { in: sectionIds } }, select: { sectionId: true, subjectId: true, staffId: true } });
      const plans = await tx.sectionSubjectPlan.findMany({ where: { academicYearId: ctx.academicYearId, sectionId: { in: sectionIds } } });
      const subjectName = new Map(refs.subjects.map((s) => [s.id, s.name]));
      const sectionName = new Map(refs.sections.map((s) => [s.id, sectionLabel(s)]));
      let touched = 0;
      for (const sectionId of sectionIds) {
        const bySubject = new Map<string, Map<string, number>>();
        for (const s of finalSlots.filter((x) => x.sectionId === sectionId)) {
          const teachers = bySubject.get(s.subjectId) ?? new Map<string, number>();
          teachers.set(s.staffId, (teachers.get(s.staffId) ?? 0) + 1);
          bySubject.set(s.subjectId, teachers);
        }
        for (const [subjectId, teachers] of bySubject) {
          const periodsPerWeek = [...teachers.values()].reduce((a, b) => a + b, 0);
          const staffId = [...teachers.entries()].sort((a, b) => b[1] - a[1])[0][0];
          const entityLabel = `${sectionName.get(sectionId)} ${subjectName.get(subjectId)}`;
          const plan = plans.find((p) => p.sectionId === sectionId && p.subjectId === subjectId);
          if (!plan) {
            const createdPlan = await tx.sectionSubjectPlan.create({ data: { ...yearWhere, sectionId, subjectId, staffId, periodsPerWeek } });
            changes.push({ action: "CREATE", entityType: "SectionSubjectPlan", entityId: createdPlan.id, entityLabel, after: createdPlan, description: "From timetable import" });
            touched++;
          } else if (!plan.staffId) {
            const updated = await tx.sectionSubjectPlan.update({ where: { id: plan.id }, data: { staffId } });
            changes.push({ action: "UPDATE", entityType: "SectionSubjectPlan", entityId: plan.id, entityLabel, before: plan, after: updated, description: "From timetable import" });
            touched++;
          }
        }
      }

      await recordAudit(ctx.session, changes, tx);
      return touched;
    },
    { timeout: 60_000 }
  );

  revalidatePath("/timetable");
  revalidatePath("/timetable/teacher");
  revalidatePath("/timetable/rooms");
  revalidatePath("/timetable/load");
  const n = ready.length;
  return {
    success: `Imported ${n} period${n === 1 ? "" : "s"} into ${sectionIds.length} section${sectionIds.length === 1 ? "" : "s"}.`,
    planRows,
    sections: result.summaries,
    problems: result.problems,
  };
}
