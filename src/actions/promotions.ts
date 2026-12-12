"use server";

import type { PromotionOutcome } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { auditRows, personLabel, recordAudit } from "@/lib/audit";
import { setCurrentAcademicYear } from "./school";
import { syncStudentLogins } from "@/lib/login-sync";
import type { ActionResult } from "./auth";

const promoteSchema = z.object({
  fromYearId: z.string().min(1),
  toYearId: z.string().min(1),
  rows: z
    .array(z.object({ studentId: z.string().min(1), outcome: z.enum(["PROMOTED", "DETAINED", "GRADUATED", "LEFT"]), toSectionId: z.string().optional() }))
    .min(1, "Pick at least one student")
    .max(500),
});

function revalidatePromotions() {
  revalidatePath("/promotions");
  revalidatePath("/students");
}

async function loadYears(schoolId: string, fromYearId: string, toYearId: string) {
  const [from, to] = await Promise.all([
    prisma.academicYear.findFirst({ where: { id: fromYearId, schoolId } }),
    prisma.academicYear.findFirst({ where: { id: toYearId, schoolId } }),
  ]);
  if (!from || !to) return { error: "Academic year not found." } as const;
  if (to.startDate <= from.startDate) return { error: "The new year must start after the year being closed." } as const;
  return { from, to } as const;
}

/**
 * Moves a batch of students into the new academic year. Promoted students go
 * to the chosen section of the next class, detained ones to a section of
 * their own class; graduated and leaving students keep their class and get
 * that status. A history row is written for every student, so the move can
 * be undone and last year's report cards still find them.
 */
export async function promoteStudents(input: z.infer<typeof promoteSchema>): Promise<ActionResult> {
  const session = await assertPermission("promotions.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;
  const parsed = promoteSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { fromYearId, toYearId, rows } = parsed.data;
  const years = await loadYears(schoolId, fromYearId, toYearId);
  if ("error" in years) return { error: years.error };

  const [students, sections, already] = await Promise.all([
    prisma.student.findMany({ where: { schoolId, id: { in: rows.map((r) => r.studentId) } }, include: { class: true, section: true } }),
    prisma.section.findMany({ where: { schoolId }, include: { class: true } }),
    prisma.studentPromotion.findMany({ where: { toYearId, studentId: { in: rows.map((r) => r.studentId) } }, select: { studentId: true } }),
  ]);
  const studentBy = new Map(students.map((s) => [s.id, s]));
  const sectionBy = new Map(sections.map((s) => [s.id, s]));
  const done = new Set(already.map((a) => a.studentId));
  const classes = [...new Map(sections.map((s) => [s.class.id, s.class])).values()].sort((a, b) => a.order - b.order);
  const nextOf = new Map(classes.map((c, i) => [c.id, classes[i + 1] ?? null]));

  type Plan = { student: (typeof students)[number]; outcome: PromotionOutcome; toSection: (typeof sections)[number] | null };
  const plans: Plan[] = [];
  for (const r of rows) {
    const student = studentBy.get(r.studentId);
    if (!student) return { error: "A student wasn't found. Refresh and try again." };
    if (done.has(student.id)) continue;
    if (student.status !== "ACTIVE") return { error: `${personLabel(student)} isn't an active student.` };
    let toSection: Plan["toSection"] = null;
    if (r.outcome === "PROMOTED" || r.outcome === "DETAINED") {
      const target = r.toSectionId ? sectionBy.get(r.toSectionId) : null;
      const expectedClassId = r.outcome === "PROMOTED" ? nextOf.get(student.classId)?.id : student.classId;
      if (!expectedClassId) return { error: `${personLabel(student)} is in the last class. Mark them Graduated instead.` };
      if (!target || target.classId !== expectedClassId) return { error: `Pick a section of the right class for ${personLabel(student)}.` };
      toSection = target;
    }
    plans.push({ student, outcome: r.outcome, toSection });
  }
  if (plans.length === 0) return { success: "These students have already been moved to the new year." };

  await prisma.$transaction(
    async (tx) => {
      for (const p of plans) {
        const s = p.student;
        await tx.studentPromotion.create({
          data: {
            schoolId,
            studentId: s.id,
            fromYearId,
            toYearId,
            fromClassId: s.classId,
            fromSectionId: s.sectionId,
            fromLabel: `${s.class.name}-${s.section.name}`,
            toClassId: p.toSection?.classId ?? null,
            toSectionId: p.toSection?.id ?? null,
            toLabel: p.toSection ? `${p.toSection.class.name}-${p.toSection.name}` : null,
            outcome: p.outcome,
            createdById: session.userId,
          },
        });
        const data =
          p.toSection
            ? { classId: p.toSection.classId, sectionId: p.toSection.id }
            : { status: p.outcome === "GRADUATED" ? ("GRADUATED" as const) : ("LEFT" as const) };
        await tx.student.update({ where: { id: s.id }, data });
      }
      await tx.auditLog.createMany({
        data: auditRows(
          session,
          plans.map((p) => ({
            action: "UPDATE" as const,
            entityType: "Student",
            entityId: p.student.id,
            entityLabel: `${personLabel(p.student)} (${p.student.admissionNumber})`,
            before: { classId: p.student.classId, sectionId: p.student.sectionId, status: p.student.status },
            after: p.toSection ? { classId: p.toSection.classId, sectionId: p.toSection.id, status: p.student.status } : { classId: p.student.classId, sectionId: p.student.sectionId, status: p.outcome === "GRADUATED" ? "GRADUATED" : "LEFT" },
            description: `${years.from.name} → ${years.to.name}: ${p.outcome.toLowerCase()}${p.toSection ? ` to ${p.toSection.class.name}-${p.toSection.name}` : ""}`,
          }))
        ),
      });
    },
    { timeout: 60_000 }
  );
  await syncStudentLogins(plans.filter((p) => !p.toSection).map((p) => p.student.id));
  revalidatePromotions();
  const counts = plans.reduce<Record<string, number>>((acc, p) => ({ ...acc, [p.outcome]: (acc[p.outcome] ?? 0) + 1 }), {});
  return {
    success: [
      counts.PROMOTED ? `${counts.PROMOTED} promoted` : null,
      counts.DETAINED ? `${counts.DETAINED} detained` : null,
      counts.GRADUATED ? `${counts.GRADUATED} graduated` : null,
      counts.LEFT ? `${counts.LEFT} marked as left` : null,
    ]
      .filter(Boolean)
      .join(", ") + ".",
  };
}

/** Puts a student back where they were before the rollover. */
export async function undoPromotion(promotionId: string): Promise<ActionResult> {
  const session = await assertPermission("promotions.manage");
  const promo = await prisma.studentPromotion.findFirst({ where: { id: promotionId, schoolId: session.schoolId ?? "" }, include: { student: true } });
  if (!promo) return { error: "Not found." };
  const [section] = await Promise.all([prisma.section.findFirst({ where: { id: promo.fromSectionId, classId: promo.fromClassId } })]);
  if (!section) return { error: `${promo.fromLabel} no longer exists, so the student can't be put back automatically. Edit their profile instead.` };

  await prisma.$transaction(async (tx) => {
    const updated = await tx.student.update({ where: { id: promo.studentId }, data: { classId: promo.fromClassId, sectionId: promo.fromSectionId, status: "ACTIVE" } });
    await tx.studentPromotion.delete({ where: { id: promo.id } });
    await recordAudit(session, { action: "UPDATE", entityType: "Student", entityId: promo.studentId, entityLabel: personLabel(promo.student), before: promo.student, after: updated, description: `Undid year-end move (${promo.outcome.toLowerCase()}), back to ${promo.fromLabel}` }, tx);
  });
  if (promo.student.status !== "ACTIVE") await syncStudentLogins([promo.studentId]);
  revalidatePromotions();
  return { success: `${personLabel(promo.student)} is back in ${promo.fromLabel}.` };
}

/** Copies last year's timetable and subject plans into the new year (sections stay the same; only for sections that have none yet). */
export async function copyTimetableToYear(fromYearId: string, toYearId: string): Promise<ActionResult> {
  const session = await assertPermission("promotions.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;
  const years = await loadYears(schoolId, fromYearId, toYearId);
  if ("error" in years) return { error: years.error };

  const [slots, plans, existingSlots, existingPlans] = await Promise.all([
    prisma.timetableSlot.findMany({ where: { schoolId, academicYearId: fromYearId } }),
    prisma.sectionSubjectPlan.findMany({ where: { schoolId, academicYearId: fromYearId } }),
    prisma.timetableSlot.findMany({ where: { schoolId, academicYearId: toYearId }, select: { sectionId: true } }),
    prisma.sectionSubjectPlan.findMany({ where: { schoolId, academicYearId: toYearId }, select: { sectionId: true } }),
  ]);
  const hasSlots = new Set(existingSlots.map((s) => s.sectionId));
  const hasPlans = new Set(existingPlans.map((s) => s.sectionId));
  const newSlots = slots.filter((s) => !hasSlots.has(s.sectionId));
  const newPlans = plans.filter((p) => !hasPlans.has(p.sectionId));
  if (newSlots.length === 0 && newPlans.length === 0) return { success: slots.length ? "The new year already has a timetable for every section." : `${years.from.name} has no timetable to copy.` };

  await prisma.$transaction([
    prisma.timetableSlot.createMany({
      data: newSlots.map((s) => ({ schoolId, sectionId: s.sectionId, subjectId: s.subjectId, staffId: s.staffId, roomId: s.roomId, periodId: s.periodId, dayOfWeek: s.dayOfWeek, academicYearId: toYearId })),
      skipDuplicates: true,
    }),
    prisma.sectionSubjectPlan.createMany({
      data: newPlans.map((p) => ({ schoolId, sectionId: p.sectionId, subjectId: p.subjectId, staffId: p.staffId, periodsPerWeek: p.periodsPerWeek, academicYearId: toYearId })),
      skipDuplicates: true,
    }),
    prisma.auditLog.createMany({
      data: auditRows(session, { action: "CREATE", entityType: "TimetableSlot", entityLabel: years.to.name, after: { slots: newSlots.length, subjectPlans: newPlans.length }, description: `Copied the timetable from ${years.from.name} to ${years.to.name}` }),
    }),
  ]);
  revalidatePath("/timetable");
  revalidatePromotions();
  return { success: `Copied ${newSlots.length} periods and ${newPlans.length} subject plans into ${years.to.name}. Adjust them in Timetable.` };
}

/** Copies each class's fee structure into the new year, moving every due date forward by the gap between the years' start dates. */
export async function copyFeeStructuresToYear(fromYearId: string, toYearId: string): Promise<ActionResult> {
  const session = await assertPermission("promotions.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;
  const years = await loadYears(schoolId, fromYearId, toYearId);
  if ("error" in years) return { error: years.error };

  const [structures, existing] = await Promise.all([
    prisma.feeStructure.findMany({ where: { schoolId, academicYearId: fromYearId }, include: { items: true } }),
    prisma.feeStructure.findMany({ where: { schoolId, academicYearId: toYearId }, select: { classId: true } }),
  ]);
  const has = new Set(existing.map((e) => e.classId));
  const todo = structures.filter((s) => !has.has(s.classId));
  if (todo.length === 0) return { success: structures.length ? "Every class already has a fee structure in the new year." : `${years.from.name} has no fee structures to copy.` };
  const shift = years.to.startDate.getTime() - years.from.startDate.getTime();

  await prisma.$transaction(
    async (tx) => {
      for (const s of todo) {
        const created = await tx.feeStructure.create({
          data: {
            schoolId,
            academicYearId: toYearId,
            classId: s.classId,
            name: s.name.includes(years.from.name) ? s.name.replace(years.from.name, years.to.name) : s.name,
            items: { create: s.items.map((i) => ({ feeCategoryId: i.feeCategoryId, installmentLabel: i.installmentLabel, amount: i.amount, dueDate: new Date(i.dueDate.getTime() + shift) })) },
          },
        });
        await recordAudit(session, { action: "CREATE", entityType: "FeeStructure", entityId: created.id, entityLabel: created.name, after: created, description: `Copied from ${years.from.name}` }, tx);
      }
    },
    { timeout: 60_000 }
  );
  revalidatePath("/fees/setup");
  revalidatePromotions();
  return { success: `Copied ${todo.length} fee structure${todo.length === 1 ? "" : "s"}. Review the amounts in Fees → Setup, then generate students' fees.` };
}

export async function makeYearCurrent(toYearId: string): Promise<ActionResult> {
  const result = await setCurrentAcademicYear(toYearId);
  revalidatePromotions();
  revalidatePath("/dashboard");
  return result;
}
