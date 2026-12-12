import "server-only";

import { prisma } from "@/lib/db";
import type { SessionPayload } from "@/lib/auth/session";
import { sectionsFor, type TeachingAssignments } from "@/lib/teaching-assignments";
import { teachingAssignments } from "@/lib/teaching-assignments.server";

/**
 * Sections and subjects for the homework form. Teachers only get what they
 * actually teach (see `teachingAssignments`); `keep` holds the homework being
 * edited on screen even if the timetable has since moved on.
 */
export async function homeworkFormOptions(
  session: Pick<SessionPayload, "role" | "staffId"> & { schoolId: string },
  keep?: { sectionId: string; subjectId: string }
) {
  const { schoolId } = session;
  const [sections, subjects] = await Promise.all([
    prisma.section.findMany({ where: { schoolId }, include: { class: true }, orderBy: [{ class: { order: "asc" } }, { name: "asc" }] }),
    prisma.subject.findMany({ where: { schoolId }, orderBy: { name: "asc" } }),
  ]);

  let teaching: TeachingAssignments | undefined;
  let sectionIds: Set<string> | null = null;
  let subjectIds: Set<string> | null = null;
  if (session.role === "TEACHER") {
    teaching = session.staffId ? await teachingAssignments(schoolId, session.staffId) : { classSectionIds: [], pairs: [] };
    sectionIds = sectionsFor(teaching);
    // A class teacher may set any subject in their own section.
    subjectIds = teaching.classSectionIds.length > 0 ? null : new Set(teaching.pairs.map(([, sub]) => sub));
    if (keep) {
      sectionIds.add(keep.sectionId);
      subjectIds?.add(keep.subjectId);
    }
  }

  return {
    teaching,
    sections: sections.filter((s) => !sectionIds || sectionIds.has(s.id)).map((s) => ({ id: s.id, label: `${s.class.name}-${s.name}` })),
    subjects: subjects.filter((s) => !subjectIds || subjectIds.has(s.id)).map((s) => ({ id: s.id, label: s.name })),
  };
}
