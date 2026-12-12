"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import {
  departmentSchema,
  holidaySchema,
  houseSchema,
  schoolClassSchema,
  schoolClassesSchema,
  sectionSchema,
  sectionsSchema,
  subjectSchema,
  type DepartmentInput,
  type HolidayInput,
  type HouseInput,
  type SchoolClassesInput,
  type SectionsInput,
  type SubjectInput,
} from "@/lib/validations/school";
import { nameSchema } from "@/lib/validations/common";
import { recordAudit } from "@/lib/audit";
import type { ActionResult } from "./auth";

const SETUP_PATH = "/school-setup";
const DAY_MS = 86_400_000;

/**
 * Many records hang off classes, sections and subjects with ON DELETE CASCADE
 * (attendance, exam marks, fee structures, syllabus…), so a delete is refused
 * while any of them exist rather than silently wiping history. Returns the
 * refusal message, or null when the record is safe to remove.
 */
function blockedBy(what: string, uses: [count: number, label: string][]): string | null {
  const used = uses.filter(([n]) => n > 0).map(([n, label]) => `${n} ${label}`);
  if (used.length === 0) return null;
  return `Can't delete ${what}: it still has ${used.join(", ")}. Move or remove those first.`;
}

// --- Departments -----------------------------------------------------------

export async function createDepartment(input: DepartmentInput): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = departmentSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const exists = await prisma.department.findUnique({
    where: { schoolId_name: { schoolId: session.schoolId, name: parsed.data.name } },
  });
  if (exists) return { error: "A department with this name already exists." };

  const department = await prisma.department.create({
    data: { schoolId: session.schoolId, name: parsed.data.name },
  });
  await recordAudit(session, { action: "CREATE", entityType: "Department", entityId: department.id, entityLabel: department.name, after: department });
  revalidatePath(SETUP_PATH);
  return { success: "Department added." };
}

export async function updateDepartment(id: string, input: DepartmentInput): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = departmentSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const dept = await prisma.department.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!dept) return { error: "Department not found." };
  const clash = await prisma.department.findFirst({
    where: { schoolId: session.schoolId, name: parsed.data.name, NOT: { id } },
  });
  if (clash) return { error: "A department with this name already exists." };

  const updated = await prisma.department.update({ where: { id }, data: { name: parsed.data.name } });
  await recordAudit(session, { action: "UPDATE", entityType: "Department", entityId: id, entityLabel: updated.name, before: dept, after: updated });
  revalidatePath(SETUP_PATH);
  return { success: "Department renamed." };
}

export async function deleteDepartment(id: string): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const dept = await prisma.department.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!dept) return { error: "Department not found." };

  // Staff and subjects keep existing; their department is simply cleared.
  await prisma.department.delete({ where: { id } });
  await recordAudit(session, { action: "DELETE", entityType: "Department", entityId: id, entityLabel: dept.name, before: dept });
  revalidatePath(SETUP_PATH);
  return { success: "Department removed." };
}

// --- Classes -----------------------------------------------------------

/** Adds several classes in order, skipping names that already exist. */
export async function createSchoolClasses(input: SchoolClassesInput): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = schoolClassesSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const schoolId = session.schoolId;

  const existing = await prisma.schoolClass.findMany({ where: { schoolId }, select: { name: true, order: true } });
  const taken = new Set(existing.map((c) => c.name.toLowerCase()));
  const names = [...new Set(parsed.data.names)].filter((n) => !taken.has(n.toLowerCase()));
  if (names.length === 0) return { error: "Those classes already exist." };

  const start = existing.reduce((max, c) => Math.max(max, c.order + 1), 0);
  const created = await prisma.schoolClass.createManyAndReturn({
    data: names.map((name, i) => ({ schoolId, name, order: start + i })),
  });
  await recordAudit(
    session,
    created.map((c) => ({ action: "CREATE" as const, entityType: "SchoolClass", entityId: c.id, entityLabel: c.name, after: c }))
  );
  revalidatePath(SETUP_PATH);
  return { success: `${created.length} ${created.length === 1 ? "class" : "classes"} added.` };
}

export async function updateSchoolClass(id: string, input: { name: string }): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = schoolClassSchema.pick({ name: true }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const cls = await prisma.schoolClass.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!cls) return { error: "Class not found." };
  const clash = await prisma.schoolClass.findFirst({
    where: { schoolId: session.schoolId, name: parsed.data.name, NOT: { id } },
  });
  if (clash) return { error: "A class with this name already exists." };

  const updated = await prisma.schoolClass.update({ where: { id }, data: { name: parsed.data.name } });
  await recordAudit(session, { action: "UPDATE", entityType: "SchoolClass", entityId: id, entityLabel: updated.name, before: cls, after: updated });
  revalidatePath(SETUP_PATH);
  return { success: "Class renamed." };
}

/** Swaps a class with its neighbour; the order drives every class list in the app. */
export async function moveSchoolClass(id: string, direction: "up" | "down"): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };

  const classes = await prisma.schoolClass.findMany({
    where: { schoolId: session.schoolId },
    orderBy: [{ order: "asc" }, { name: "asc" }],
  });
  const index = classes.findIndex((c) => c.id === id);
  if (index < 0) return { error: "Class not found." };
  const target = direction === "up" ? index - 1 : index + 1;
  if (target < 0 || target >= classes.length) return {};

  const reordered = [...classes];
  [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
  // Renumber everything so legacy duplicate orders can't make a move a no-op.
  const changed = reordered.map((c, order) => ({ c, order })).filter(({ c, order }) => c.order !== order);
  await prisma.$transaction(changed.map(({ c, order }) => prisma.schoolClass.update({ where: { id: c.id }, data: { order } })));
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "SchoolClass",
    entityId: id,
    entityLabel: classes[index].name,
    description: `Moved "${classes[index].name}" ${direction} in the class order`,
  });
  revalidatePath(SETUP_PATH);
  return {};
}

export async function deleteSchoolClass(id: string): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const cls = await prisma.schoolClass.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!cls) return { error: "Class not found." };

  const inSection = { section: { classId: id } };
  const [students, attendance, periods, homework, feeStructures, examSubjects, syllabusUnits] = await Promise.all([
    prisma.student.count({ where: { classId: id } }),
    prisma.studentAttendance.count({ where: inSection }),
    prisma.timetableSlot.count({ where: inSection }),
    prisma.homework.count({ where: inSection }),
    prisma.feeStructure.count({ where: { classId: id } }),
    prisma.examSubject.count({ where: { classId: id } }),
    prisma.syllabusUnit.count({ where: { classId: id } }),
  ]);
  const blocked = blockedBy(`"${cls.name}"`, [
    [students, "student(s)"],
    [attendance, "attendance record(s)"],
    [periods, "timetable period(s)"],
    [homework, "homework item(s)"],
    [feeStructures, "fee structure(s)"],
    [examSubjects, "exam paper(s)"],
    [syllabusUnits, "syllabus unit(s)"],
  ]);
  if (blocked) return { error: blocked };

  await prisma.schoolClass.delete({ where: { id } });
  await recordAudit(session, { action: "DELETE", entityType: "SchoolClass", entityId: id, entityLabel: cls.name, before: cls });
  revalidatePath(SETUP_PATH);
  return { success: "Class removed." };
}

// --- Sections -----------------------------------------------------------

/** Adds several sections to one class ("A, B, C"), skipping ones that exist. */
export async function createSections(input: SectionsInput): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = sectionsSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const schoolId = session.schoolId;
  const { classId } = parsed.data;

  const cls = await prisma.schoolClass.findFirst({ where: { id: classId, schoolId } });
  if (!cls) return { error: "Class not found." };

  const existing = await prisma.section.findMany({ where: { schoolId, classId }, select: { name: true } });
  const taken = new Set(existing.map((s) => s.name.toLowerCase()));
  const names = [...new Set(parsed.data.names)].filter((n) => !taken.has(n.toLowerCase()));
  if (names.length === 0) {
    return { error: parsed.data.names.length === 1 ? "That section already exists for this class." : "Those sections already exist for this class." };
  }

  const created = await prisma.section.createManyAndReturn({ data: names.map((name) => ({ schoolId, classId, name })) });
  await recordAudit(
    session,
    created.map((s) => ({ action: "CREATE" as const, entityType: "Section", entityId: s.id, entityLabel: `${cls.name} ${s.name}`, after: s }))
  );
  revalidatePath(SETUP_PATH);
  return { success: created.length === 1 ? "Section added." : `${created.length} sections added.` };
}

export async function updateSection(id: string, input: { name: string }): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = sectionSchema.pick({ name: true }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const section = await prisma.section.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!section) return { error: "Section not found." };
  const clash = await prisma.section.findFirst({
    where: { schoolId: session.schoolId, classId: section.classId, name: parsed.data.name, NOT: { id } },
  });
  if (clash) return { error: "A section with this name already exists for this class." };

  const updated = await prisma.section.update({ where: { id }, data: { name: parsed.data.name } });
  await recordAudit(session, { action: "UPDATE", entityType: "Section", entityId: id, entityLabel: updated.name, before: section, after: updated });
  revalidatePath(SETUP_PATH);
  return { success: "Section renamed." };
}

export async function updateSectionClassTeacher(
  sectionId: string,
  classTeacherId: string | null
): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const section = await prisma.section.findFirst({
    where: { id: sectionId, schoolId: session.schoolId },
  });
  if (!section) return { error: "Section not found." };
  if (classTeacherId) {
    const teacher = await prisma.staff.findFirst({ where: { id: classTeacherId, schoolId: session.schoolId } });
    if (!teacher) return { error: "Staff member not found." };
  }

  const updated = await prisma.section.update({
    where: { id: sectionId },
    data: { classTeacherId },
  });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "Section",
    entityId: sectionId,
    entityLabel: section.name,
    before: section,
    after: updated,
  });

  revalidatePath(SETUP_PATH);
  return { success: classTeacherId ? "Class teacher assigned." : "Class teacher removed." };
}

export async function deleteSection(id: string): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const section = await prisma.section.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!section) return { error: "Section not found." };

  const [students, attendance, periods, homework] = await Promise.all([
    prisma.student.count({ where: { sectionId: id } }),
    prisma.studentAttendance.count({ where: { sectionId: id } }),
    prisma.timetableSlot.count({ where: { sectionId: id } }),
    prisma.homework.count({ where: { sectionId: id } }),
  ]);
  const blocked = blockedBy(`section ${section.name}`, [
    [students, "student(s)"],
    [attendance, "attendance record(s)"],
    [periods, "timetable period(s)"],
    [homework, "homework item(s)"],
  ]);
  if (blocked) return { error: blocked };

  await prisma.section.delete({ where: { id } });
  await recordAudit(session, { action: "DELETE", entityType: "Section", entityId: id, entityLabel: section.name, before: section });
  revalidatePath(SETUP_PATH);
  return { success: "Section removed." };
}

// --- Subjects -----------------------------------------------------------

export async function createSubject(input: SubjectInput): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = subjectSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const exists = await prisma.subject.findUnique({
    where: { schoolId_code: { schoolId: session.schoolId, code: parsed.data.code } },
  });
  if (exists) return { error: "A subject with this code already exists." };
  if (parsed.data.departmentId) {
    const dept = await prisma.department.findFirst({ where: { id: parsed.data.departmentId, schoolId: session.schoolId } });
    if (!dept) return { error: "Department not found." };
  }

  const subject = await prisma.subject.create({
    data: {
      schoolId: session.schoolId,
      name: parsed.data.name,
      code: parsed.data.code,
      departmentId: parsed.data.departmentId || null,
    },
  });
  await recordAudit(session, { action: "CREATE", entityType: "Subject", entityId: subject.id, entityLabel: `${subject.name} (${subject.code})`, after: subject });
  revalidatePath(SETUP_PATH);
  return { success: "Subject added." };
}

export async function updateSubject(id: string, input: SubjectInput): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = subjectSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const subject = await prisma.subject.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!subject) return { error: "Subject not found." };
  const clash = await prisma.subject.findFirst({
    where: { schoolId: session.schoolId, code: parsed.data.code, NOT: { id } },
  });
  if (clash) return { error: "A subject with this code already exists." };
  if (parsed.data.departmentId) {
    const dept = await prisma.department.findFirst({ where: { id: parsed.data.departmentId, schoolId: session.schoolId } });
    if (!dept) return { error: "Department not found." };
  }

  const updated = await prisma.subject.update({
    where: { id },
    data: { name: parsed.data.name, code: parsed.data.code, departmentId: parsed.data.departmentId || null },
  });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "Subject",
    entityId: id,
    entityLabel: `${updated.name} (${updated.code})`,
    before: subject,
    after: updated,
  });
  revalidatePath(SETUP_PATH);
  return { success: "Subject updated." };
}

export async function deleteSubject(id: string): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const subject = await prisma.subject.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!subject) return { error: "Subject not found." };

  const [periods, homework, examSubjects, syllabusUnits] = await Promise.all([
    prisma.timetableSlot.count({ where: { subjectId: id } }),
    prisma.homework.count({ where: { subjectId: id } }),
    prisma.examSubject.count({ where: { subjectId: id } }),
    prisma.syllabusUnit.count({ where: { subjectId: id } }),
  ]);
  const blocked = blockedBy(`${subject.name}`, [
    [periods, "timetable period(s)"],
    [homework, "homework item(s)"],
    [examSubjects, "exam paper(s)"],
    [syllabusUnits, "syllabus unit(s)"],
  ]);
  if (blocked) return { error: blocked };

  await prisma.subject.delete({ where: { id } });
  await recordAudit(session, { action: "DELETE", entityType: "Subject", entityId: id, entityLabel: `${subject.name} (${subject.code})`, before: subject });
  revalidatePath(SETUP_PATH);
  return { success: "Subject removed." };
}

// --- Houses -----------------------------------------------------------

export async function createHouse(input: HouseInput): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = houseSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const exists = await prisma.house.findUnique({
    where: { schoolId_name: { schoolId: session.schoolId, name: parsed.data.name } },
  });
  if (exists) return { error: "A house with this name already exists." };

  const house = await prisma.house.create({
    data: { schoolId: session.schoolId, name: parsed.data.name, color: parsed.data.color },
  });
  await recordAudit(session, { action: "CREATE", entityType: "House", entityId: house.id, entityLabel: house.name, after: house });
  revalidatePath(SETUP_PATH);
  return { success: "House added." };
}

export async function updateHouse(id: string, input: HouseInput): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = houseSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const house = await prisma.house.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!house) return { error: "House not found." };
  const clash = await prisma.house.findFirst({ where: { schoolId: session.schoolId, name: parsed.data.name, NOT: { id } } });
  if (clash) return { error: "A house with this name already exists." };

  const updated = await prisma.house.update({ where: { id }, data: { name: parsed.data.name, color: parsed.data.color } });
  await recordAudit(session, { action: "UPDATE", entityType: "House", entityId: id, entityLabel: updated.name, before: house, after: updated });
  revalidatePath(SETUP_PATH);
  return { success: "House updated." };
}

export async function deleteHouse(id: string): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const house = await prisma.house.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!house) return { error: "House not found." };

  // Students stay; their house is simply cleared.
  await prisma.house.delete({ where: { id } });
  await recordAudit(session, { action: "DELETE", entityType: "House", entityId: id, entityLabel: house.name, before: house });
  revalidatePath(SETUP_PATH);
  return { success: "House removed." };
}

// --- Holidays -----------------------------------------------------------

/**
 * Adds a holiday — or a multi-day break, stored as one row per day so the
 * date-based holiday checks elsewhere (leave, attendance, exams) keep working.
 * Each day is linked to the academic year it falls in.
 */
export async function createHoliday(input: HolidayInput): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = holidaySchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const schoolId = session.schoolId;
  const { name, date, endDate } = parsed.data;

  const days: Date[] = [];
  for (let t = date.getTime(); t <= (endDate ?? date).getTime(); t += DAY_MS) days.push(new Date(t));

  const years = await prisma.academicYear.findMany({ where: { schoolId }, select: { id: true, startDate: true, endDate: true } });
  const yearFor = (day: Date) =>
    parsed.data.academicYearId || years.find((y) => y.startDate <= day && day <= y.endDate)?.id || null;

  const created = await prisma.holiday.createManyAndReturn({
    data: days.map((day) => ({ schoolId, name, date: day, academicYearId: yearFor(day) })),
  });
  await recordAudit(
    session,
    created.map((h) => ({ action: "CREATE" as const, entityType: "Holiday", entityId: h.id, entityLabel: h.name, after: h }))
  );
  revalidatePath(SETUP_PATH);
  return { success: days.length === 1 ? "Holiday added." : `${name} added (${days.length} days).` };
}

/** Renames a holiday or every day of a multi-day break. */
export async function renameHolidays(ids: string[], name: string): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = nameSchema.safeParse(name);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const holidays = await prisma.holiday.findMany({ where: { id: { in: ids }, schoolId: session.schoolId } });
  if (holidays.length === 0) return { error: "Holiday not found." };

  await prisma.holiday.updateMany({ where: { id: { in: holidays.map((h) => h.id) } }, data: { name: parsed.data } });
  await recordAudit(
    session,
    holidays.map((h) => ({
      action: "UPDATE" as const,
      entityType: "Holiday",
      entityId: h.id,
      entityLabel: parsed.data,
      before: h,
      after: { ...h, name: parsed.data },
    }))
  );
  revalidatePath(SETUP_PATH);
  return { success: "Holiday renamed." };
}

/** Removes a holiday or every day of a multi-day break. */
export async function deleteHolidays(ids: string[]): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const holidays = await prisma.holiday.findMany({ where: { id: { in: ids }, schoolId: session.schoolId } });
  if (holidays.length === 0) return { error: "Holiday not found." };

  await prisma.holiday.deleteMany({ where: { id: { in: holidays.map((h) => h.id) } } });
  await recordAudit(
    session,
    holidays.map((h) => ({ action: "DELETE" as const, entityType: "Holiday", entityId: h.id, entityLabel: h.name, before: h }))
  );
  revalidatePath(SETUP_PATH);
  return { success: holidays.length === 1 ? "Holiday removed." : `${holidays[0].name} removed (${holidays.length} days).` };
}
