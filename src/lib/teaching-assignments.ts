/**
 * What a teacher actually teaches, used to scope homework:
 *  - every subject in sections where they're the class teacher, and
 *  - each section + subject they're on this year's timetable or subject plan for.
 * Having a subject on their profile alone isn't enough — that would open every section.
 */
export type TeachingAssignments = {
  /** Sections where they're class teacher: any subject may be set. */
  classSectionIds: string[];
  /** [sectionId, subjectId] pairs from the timetable and subject plans. */
  pairs: [string, string][];
};

export function canTeach(a: TeachingAssignments, sectionId: string, subjectId: string): boolean {
  return a.classSectionIds.includes(sectionId) || a.pairs.some(([sec, sub]) => sec === sectionId && sub === subjectId);
}

/** Sections the teacher may set this subject for (or any of their sections when no subject is chosen yet). */
export function sectionsFor(a: TeachingAssignments, subjectId?: string): Set<string> {
  return new Set([...a.classSectionIds, ...a.pairs.filter(([, sub]) => !subjectId || sub === subjectId).map(([sec]) => sec)]);
}
