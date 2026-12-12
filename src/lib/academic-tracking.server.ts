import "server-only";

import { prisma } from "@/lib/db";
import { teachingAssignments } from "@/lib/teaching-assignments.server";

/**
 * All class+subject pairs a teacher is responsible for: each subject they
 * teach (timetable or subject plan) in some section of the class, plus every
 * subject in classes where they are class teacher of a section.
 */
export async function getTeacherClassSubjectAccess(
  schoolId: string,
  staffId: string
): Promise<{ classId: string; subjectId: string }[]> {
  const teaching = await teachingAssignments(schoolId, staffId);
  const sectionIds = [...new Set([...teaching.classSectionIds, ...teaching.pairs.map(([sectionId]) => sectionId)])];
  if (sectionIds.length === 0) return [];

  const [sections, allSubjects] = await Promise.all([
    prisma.section.findMany({ where: { schoolId, id: { in: sectionIds } }, select: { id: true, classId: true } }),
    teaching.classSectionIds.length > 0 ? prisma.subject.findMany({ where: { schoolId }, select: { id: true } }) : [],
  ]);
  const classOf = new Map(sections.map((s) => [s.id, s.classId]));

  const pairs = new Map<string, { classId: string; subjectId: string }>();
  const add = (classId: string | undefined, subjectId: string) => {
    if (classId) pairs.set(`${classId}:${subjectId}`, { classId, subjectId });
  };
  for (const [sectionId, subjectId] of teaching.pairs) add(classOf.get(sectionId), subjectId);
  for (const sectionId of teaching.classSectionIds) {
    for (const subject of allSubjects) add(classOf.get(sectionId), subject.id);
  }
  return [...pairs.values()];
}

/** Whether a teacher is responsible for a given class+subject (see getTeacherClassSubjectAccess). */
export async function canTeachClassSubject(
  schoolId: string,
  staffId: string,
  classId: string,
  subjectId: string
): Promise<boolean> {
  const access = await getTeacherClassSubjectAccess(schoolId, staffId);
  return access.some((p) => p.classId === classId && p.subjectId === subjectId);
}

/** The school's current academic year, falling back to the most recent one. */
export async function resolveAcademicYearId(schoolId: string): Promise<string | null> {
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { currentAcademicYearId: true } });
  if (school?.currentAcademicYearId) return school.currentAcademicYearId;
  const latest = await prisma.academicYear.findFirst({ where: { schoolId }, orderBy: { startDate: "desc" } });
  return latest?.id ?? null;
}
