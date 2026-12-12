"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { auditRows, recordAudit } from "@/lib/audit";
import { roleCan } from "@/lib/rbac";
import { CO_SCHOLASTIC_GRADE_SET, DEFAULT_CO_SCHOLASTIC_AREAS } from "@/lib/co-scholastic";
import type { ActionResult } from "./auth";

type FormValues = Record<string, string>;
const areaName = z.string({ message: "Name the area" }).trim().min(2, "Name the area").max(60, "Keep the name under 60 characters");

function revalidateAreas() {
  revalidatePath("/exams/settings");
}

export async function addCoScholasticArea(values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("exams.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = areaName.safeParse(values.name);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid name." };
  const count = await prisma.coScholasticArea.count({ where: { schoolId: session.schoolId } });
  try {
    await prisma.$transaction(async (tx) => {
      const area = await tx.coScholasticArea.create({ data: { schoolId: session.schoolId!, name: parsed.data, order: count } });
      await recordAudit(session, { action: "CREATE", entityType: "CoScholasticArea", entityId: area.id, entityLabel: area.name, after: area }, tx);
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { error: "There's already an area with that name." };
    throw err;
  }
  revalidateAreas();
  return { success: `${parsed.data} added.` };
}

export async function addDefaultCoScholasticAreas(): Promise<ActionResult> {
  const session = await assertPermission("exams.manage");
  if (!session.schoolId) return { error: "No school context." };
  const existing = await prisma.coScholasticArea.findMany({ where: { schoolId: session.schoolId }, select: { name: true } });
  const have = new Set(existing.map((a) => a.name.toLowerCase()));
  const missing = DEFAULT_CO_SCHOLASTIC_AREAS.filter((n) => !have.has(n.toLowerCase()));
  if (missing.length === 0) return { success: "The standard areas are already set up." };
  await prisma.$transaction([
    prisma.coScholasticArea.createMany({ data: missing.map((name, i) => ({ schoolId: session.schoolId!, name, order: existing.length + i })) }),
    prisma.auditLog.createMany({ data: auditRows(session, missing.map((name) => ({ action: "CREATE" as const, entityType: "CoScholasticArea", entityLabel: name, after: { name } }))) }),
  ]);
  revalidateAreas();
  return { success: `Added ${missing.join(", ")}.` };
}

export async function updateCoScholasticArea(areaId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("exams.manage");
  const area = await prisma.coScholasticArea.findFirst({ where: { id: areaId, schoolId: session.schoolId ?? "" } });
  if (!area) return { error: "Area not found." };
  const parsed = areaName.safeParse(values.name);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid name." };
  const isActive = values.isActive ? values.isActive === "true" : area.isActive;
  try {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.coScholasticArea.update({ where: { id: area.id }, data: { name: parsed.data, isActive } });
      await recordAudit(session, { action: "UPDATE", entityType: "CoScholasticArea", entityId: area.id, entityLabel: updated.name, before: area, after: updated }, tx);
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { error: "There's already an area with that name." };
    throw err;
  }
  revalidateAreas();
  return { success: "Saved." };
}

export async function deleteCoScholasticArea(areaId: string): Promise<ActionResult> {
  const session = await assertPermission("exams.manage");
  const area = await prisma.coScholasticArea.findFirst({ where: { id: areaId, schoolId: session.schoolId ?? "" }, include: { _count: { select: { grades: true } } } });
  if (!area) return { error: "Area not found." };
  if (area._count.grades > 0) return { error: `${area.name} already has grades on report cards. Switch it off instead so old cards stay intact.` };
  await prisma.$transaction(async (tx) => {
    await tx.coScholasticArea.delete({ where: { id: area.id } });
    await recordAudit(session, { action: "DELETE", entityType: "CoScholasticArea", entityId: area.id, entityLabel: area.name, before: area }, tx);
  });
  revalidateAreas();
  return { success: `${area.name} removed.` };
}

const gradesSchema = z.object({
  entries: z
    .array(z.object({ studentId: z.string().min(1), areaId: z.string().min(1), grade: z.string().trim().max(2) }))
    .max(5000),
});

/** Saves changed co-scholastic grades for one exam. Same rule as remarks: the class teacher, or an exam admin. */
export async function saveCoScholasticGrades(examId: string, input: z.infer<typeof gradesSchema>): Promise<ActionResult> {
  const session = await assertPermission("exams.enterMarks");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;
  const parsed = gradesSchema.safeParse(input);
  if (!parsed.success) return { error: "Some grades couldn't be read. Refresh and try again." };
  if (parsed.data.entries.some((e) => e.grade && !CO_SCHOLASTIC_GRADE_SET.has(e.grade))) return { error: "Grades must be A to E." };

  const exam = await prisma.exam.findFirst({ where: { id: examId, schoolId } });
  if (!exam) return { error: "Exam not found." };
  const studentIds = [...new Set(parsed.data.entries.map((e) => e.studentId))];
  const areaIds = [...new Set(parsed.data.entries.map((e) => e.areaId))];
  const [students, areas, existing] = await Promise.all([
    prisma.student.findMany({ where: { id: { in: studentIds }, schoolId }, include: { section: true } }),
    prisma.coScholasticArea.findMany({ where: { id: { in: areaIds }, schoolId } }),
    prisma.coScholasticGrade.findMany({ where: { examId, studentId: { in: studentIds } } }),
  ]);
  if (areas.length !== areaIds.length) return { error: "An area was removed. Refresh and try again." };
  const byId = new Map(students.map((s) => [s.id, s]));
  const isManager = roleCan(session, "exams.manage");
  for (const id of studentIds) {
    const st = byId.get(id);
    if (!st) return { error: "Student not found." };
    if (!isManager && (!session.staffId || st.section.classTeacherId !== session.staffId)) return { error: "Only the class teacher can grade co-scholastic areas." };
  }

  const key = (s: string, a: string) => `${s}:${a}`;
  const before = new Map(existing.map((g) => [key(g.studentId, g.areaId), g.grade]));
  const changed = parsed.data.entries.filter((e) => (before.get(key(e.studentId, e.areaId)) ?? "") !== e.grade);
  if (changed.length === 0) return { success: "No changes to save." };
  const areaBy = new Map(areas.map((a) => [a.id, a.name]));

  await prisma.$transaction([
    ...changed.map((e) =>
      e.grade
        ? prisma.coScholasticGrade.upsert({
            where: { examId_studentId_areaId: { examId, studentId: e.studentId, areaId: e.areaId } },
            create: { schoolId, examId, studentId: e.studentId, areaId: e.areaId, grade: e.grade, updatedById: session.userId },
            update: { grade: e.grade, updatedById: session.userId },
          })
        : prisma.coScholasticGrade.deleteMany({ where: { examId, studentId: e.studentId, areaId: e.areaId } })
    ),
    prisma.auditLog.createMany({
      data: auditRows(
        session,
        changed.map((e) => {
          const st = byId.get(e.studentId)!;
          const prev = before.get(key(e.studentId, e.areaId));
          return {
            action: (!prev ? "CREATE" : e.grade ? "UPDATE" : "DELETE") as "CREATE" | "UPDATE" | "DELETE",
            entityType: "CoScholasticGrade",
            entityLabel: `${st.firstName} ${st.lastName} — ${areaBy.get(e.areaId)} — ${exam.name}`,
            before: prev ? { grade: prev } : null,
            after: e.grade ? { grade: e.grade } : null,
          };
        })
      ),
    }),
  ]);
  revalidatePath(`/exams/${examId}`);
  return { success: `Saved ${changed.length} grade${changed.length === 1 ? "" : "s"}.` };
}
