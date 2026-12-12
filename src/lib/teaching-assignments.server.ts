import "server-only";

import { prisma } from "@/lib/db";
import type { TeachingAssignments } from "@/lib/teaching-assignments";

/** Loads a teacher's class-teacher sections and timetable/plan pairs for the active year. */
export async function teachingAssignments(schoolId: string, staffId: string): Promise<TeachingAssignments> {
  const activeYear = await prisma.academicYear.findFirst({ where: { schoolId, isActive: true }, select: { id: true } });
  const yearFilter = activeYear ? { academicYearId: activeYear.id } : {};

  const [classSections, slots, plans] = await Promise.all([
    prisma.section.findMany({ where: { schoolId, classTeacherId: staffId }, select: { id: true } }),
    prisma.timetableSlot.findMany({
      where: { schoolId, staffId, ...yearFilter },
      select: { sectionId: true, subjectId: true },
      distinct: ["sectionId", "subjectId"],
    }),
    prisma.sectionSubjectPlan.findMany({ where: { schoolId, staffId, ...yearFilter }, select: { sectionId: true, subjectId: true } }),
  ]);

  const seen = new Set<string>();
  const pairs: [string, string][] = [];
  for (const { sectionId, subjectId } of [...slots, ...plans]) {
    const key = `${sectionId}:${subjectId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push([sectionId, subjectId]);
  }
  return { classSectionIds: classSections.map((s) => s.id), pairs };
}
