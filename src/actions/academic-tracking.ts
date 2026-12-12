"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import {
  createSyllabusUnitSchema,
  updateSyllabusUnitSchema,
  createSyllabusTopicSchema,
  toggleSyllabusTopicSchema,
  reorderSyllabusItemSchema,
  type CreateSyllabusUnitFormInput,
  type UpdateSyllabusUnitFormInput,
  type CreateSyllabusTopicInput,
  type ToggleSyllabusTopicInput,
  type ReorderSyllabusItemInput,
} from "@/lib/validations/academic-tracking";
import { auditRows, recordAudit } from "@/lib/audit";
import { canTeachClassSubject, resolveAcademicYearId } from "@/lib/academic-tracking.server";
import type { ActionResult } from "./auth";

export async function createSyllabusUnit(
  input: CreateSyllabusUnitFormInput
): Promise<ActionResult & { unitId?: string }> {
  const session = await assertPermission("academics.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = createSyllabusUnitSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { classId, subjectId, name, targetDate } = parsed.data;

  const [klass, subject] = await Promise.all([
    prisma.schoolClass.findFirst({ where: { id: classId, schoolId: session.schoolId } }),
    prisma.subject.findFirst({ where: { id: subjectId, schoolId: session.schoolId } }),
  ]);
  if (!klass) return { error: "Class not found." };
  if (!subject) return { error: "Subject not found." };

  const academicYearId = await resolveAcademicYearId(session.schoolId);
  if (!academicYearId) return { error: "Set an academic year in School Setup first." };

  const maxOrder = await prisma.syllabusUnit.aggregate({
    where: { schoolId: session.schoolId, academicYearId, classId, subjectId },
    _max: { order: true },
  });

  const unit = await prisma.syllabusUnit.create({
    data: {
      schoolId: session.schoolId,
      academicYearId,
      classId,
      subjectId,
      name,
      targetDate: targetDate ?? null,
      order: (maxOrder._max.order ?? -1) + 1,
    },
  });
  await recordAudit(session, {
    action: "CREATE",
    entityType: "SyllabusUnit",
    entityId: unit.id,
    entityLabel: `${unit.name} (${klass.name}, ${subject.name})`,
    after: unit,
  });

  revalidatePath("/academics");
  return { success: "Unit created.", unitId: unit.id };
}

export async function updateSyllabusUnit(id: string, input: UpdateSyllabusUnitFormInput): Promise<ActionResult> {
  const session = await assertPermission("academics.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = updateSyllabusUnitSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { name, targetDate } = parsed.data;

  const unit = await prisma.syllabusUnit.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!unit) return { error: "Unit not found." };

  const updated = await prisma.syllabusUnit.update({ where: { id }, data: { name, targetDate: targetDate ?? null } });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "SyllabusUnit",
    entityId: id,
    entityLabel: updated.name,
    before: unit,
    after: updated,
  });

  revalidatePath("/academics");
  return { success: "Unit updated." };
}

export async function deleteSyllabusUnit(id: string): Promise<ActionResult> {
  const session = await assertPermission("academics.manage");
  if (!session.schoolId) return { error: "No school context." };

  const unit = await prisma.syllabusUnit.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!unit) return { error: "Unit not found." };

  await prisma.syllabusUnit.delete({ where: { id } });
  await recordAudit(session, { action: "DELETE", entityType: "SyllabusUnit", entityId: id, entityLabel: unit.name, before: unit });

  revalidatePath("/academics");
  return { success: "Unit deleted." };
}

export async function reorderSyllabusUnit(input: ReorderSyllabusItemInput): Promise<ActionResult> {
  const session = await assertPermission("academics.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = reorderSyllabusItemSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid input." };
  const { id, direction } = parsed.data;

  const unit = await prisma.syllabusUnit.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!unit) return { error: "Unit not found." };

  const neighbor = await prisma.syllabusUnit.findFirst({
    where: {
      schoolId: session.schoolId,
      academicYearId: unit.academicYearId,
      classId: unit.classId,
      subjectId: unit.subjectId,
      order: direction === "up" ? { lt: unit.order } : { gt: unit.order },
    },
    orderBy: { order: direction === "up" ? "desc" : "asc" },
  });
  if (!neighbor) return { error: "Already at the edge." };

  await prisma.$transaction([
    prisma.syllabusUnit.update({ where: { id: unit.id }, data: { order: neighbor.order } }),
    prisma.syllabusUnit.update({ where: { id: neighbor.id }, data: { order: unit.order } }),
    prisma.auditLog.createMany({
      data: auditRows(session, {
        action: "UPDATE",
        entityType: "SyllabusUnit",
        entityId: unit.id,
        entityLabel: unit.name,
        before: { order: unit.order },
        after: { order: neighbor.order },
        description: `Moved ${direction}`,
      }),
    }),
  ]);

  revalidatePath("/academics");
  return { success: "Reordered." };
}

export async function createSyllabusTopic(
  input: CreateSyllabusTopicInput
): Promise<ActionResult & { topicId?: string }> {
  const session = await assertPermission("academics.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = createSyllabusTopicSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { unitId, name } = parsed.data;

  const unit = await prisma.syllabusUnit.findFirst({ where: { id: unitId, schoolId: session.schoolId } });
  if (!unit) return { error: "Unit not found." };

  const maxOrder = await prisma.syllabusTopic.aggregate({ where: { unitId }, _max: { order: true } });
  const topic = await prisma.syllabusTopic.create({
    data: { unitId, name, order: (maxOrder._max.order ?? -1) + 1 },
  });
  await recordAudit(session, {
    action: "CREATE",
    entityType: "SyllabusTopic",
    entityId: topic.id,
    entityLabel: `${topic.name} (${unit.name})`,
    after: topic,
  });

  revalidatePath("/academics");
  return { success: "Topic added.", topicId: topic.id };
}

export async function renameSyllabusTopic(id: string, name: string): Promise<ActionResult> {
  const session = await assertPermission("academics.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = createSyllabusTopicSchema.shape.name.safeParse(name);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid name." };

  const topic = await prisma.syllabusTopic.findFirst({ where: { id }, include: { unit: true } });
  if (!topic || topic.unit.schoolId !== session.schoolId) return { error: "Topic not found." };
  if (topic.name === parsed.data) return { success: "Topic renamed." };

  const updated = await prisma.syllabusTopic.update({ where: { id }, data: { name: parsed.data } });
  const { unit, ...before } = topic;
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "SyllabusTopic",
    entityId: id,
    entityLabel: `${updated.name} (${unit.name})`,
    before,
    after: updated,
  });

  revalidatePath("/academics");
  return { success: "Topic renamed." };
}

export async function deleteSyllabusTopic(id: string): Promise<ActionResult> {
  const session = await assertPermission("academics.manage");
  if (!session.schoolId) return { error: "No school context." };

  const topic = await prisma.syllabusTopic.findFirst({ where: { id }, include: { unit: true } });
  if (!topic || topic.unit.schoolId !== session.schoolId) return { error: "Topic not found." };

  await prisma.syllabusTopic.delete({ where: { id } });
  await recordAudit(session, {
    action: "DELETE",
    entityType: "SyllabusTopic",
    entityId: id,
    entityLabel: `${topic.name} (${topic.unit.name})`,
    before: topic,
  });

  revalidatePath("/academics");
  return { success: "Topic removed." };
}

export async function reorderSyllabusTopic(input: ReorderSyllabusItemInput): Promise<ActionResult> {
  const session = await assertPermission("academics.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = reorderSyllabusItemSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid input." };
  const { id, direction } = parsed.data;

  const topic = await prisma.syllabusTopic.findFirst({ where: { id }, include: { unit: true } });
  if (!topic || topic.unit.schoolId !== session.schoolId) return { error: "Topic not found." };

  const neighbor = await prisma.syllabusTopic.findFirst({
    where: {
      unitId: topic.unitId,
      order: direction === "up" ? { lt: topic.order } : { gt: topic.order },
    },
    orderBy: { order: direction === "up" ? "desc" : "asc" },
  });
  if (!neighbor) return { error: "Already at the edge." };

  await prisma.$transaction([
    prisma.syllabusTopic.update({ where: { id: topic.id }, data: { order: neighbor.order } }),
    prisma.syllabusTopic.update({ where: { id: neighbor.id }, data: { order: topic.order } }),
    prisma.auditLog.createMany({
      data: auditRows(session, {
        action: "UPDATE",
        entityType: "SyllabusTopic",
        entityId: topic.id,
        entityLabel: `${topic.name} (${topic.unit.name})`,
        before: { order: topic.order },
        after: { order: neighbor.order },
        description: `Moved ${direction}`,
      }),
    }),
  ]);

  revalidatePath("/academics");
  return { success: "Reordered." };
}

export async function toggleSyllabusTopic(input: ToggleSyllabusTopicInput): Promise<ActionResult> {
  const session = await assertPermission("academics.trackProgress");
  if (!session.schoolId) return { error: "No school context." };
  if (!session.staffId) return { error: "No staff profile linked to your account." };

  const parsed = toggleSyllabusTopicSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid input." };
  const { topicId, isCompleted } = parsed.data;

  const topic = await prisma.syllabusTopic.findFirst({ where: { id: topicId }, include: { unit: true } });
  if (!topic || topic.unit.schoolId !== session.schoolId) return { error: "Topic not found." };

  const allowed = await canTeachClassSubject(session.schoolId, session.staffId, topic.unit.classId, topic.unit.subjectId);
  if (!allowed) return { error: "You can only track progress for a class and subject you teach." };

  const updated = await prisma.syllabusTopic.update({
    where: { id: topicId },
    data: isCompleted
      ? { isCompleted: true, completedAt: new Date(), completedById: session.staffId }
      : { isCompleted: false, completedAt: null, completedById: null },
  });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "SyllabusTopic",
    entityId: topicId,
    entityLabel: `${topic.name} (${topic.unit.name})`,
    before: topic,
    after: updated,
  });

  revalidatePath("/academics");
  return { success: isCompleted ? "Marked complete." : "Marked incomplete." };
}
