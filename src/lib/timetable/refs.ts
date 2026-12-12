import "server-only";
import { prisma } from "@/lib/db";
import { WEEKDAY_LABELS } from "@/lib/weekdays";
import { teachingStaffWhere } from "@/lib/teaching-staff";
import type { TtRefs } from "./sheet";

/** Everything the timetable spreadsheet needs to write or read a school's sheets. */
export async function loadTimetableRefs(schoolId: string, academicYearId: string): Promise<TtRefs> {
  const [school, sections, periods, subjects, staff, teachingIds, rooms, plans] = await Promise.all([
    prisma.school.findUnique({ where: { id: schoolId }, select: { workingDays: true } }),
    prisma.section.findMany({ where: { schoolId }, include: { class: true }, orderBy: [{ class: { order: "asc" } }, { name: "asc" }] }),
    prisma.timetablePeriod.findMany({ where: { schoolId }, orderBy: { order: "asc" } }),
    prisma.subject.findMany({ where: { schoolId }, orderBy: { name: "asc" } }),
    prisma.staff.findMany({ where: { schoolId, employmentStatus: "ACTIVE" }, include: { subjects: { select: { subjectId: true } } } }),
    prisma.staff.findMany({ where: { schoolId, ...teachingStaffWhere }, select: { id: true } }),
    prisma.room.findMany({ where: { schoolId }, orderBy: { name: "asc" } }),
    prisma.sectionSubjectPlan.findMany({ where: { schoolId, academicYearId }, select: { sectionId: true, subjectId: true, staffId: true } }),
  ]);
  const teaching = new Set(teachingIds.map((s) => s.id));
  return {
    sections: sections.map((s) => ({ id: s.id, className: s.class.name, name: s.name })),
    days: (school?.workingDays ?? [1, 2, 3, 4, 5, 6]).map((v) => ({ value: v, label: WEEKDAY_LABELS[v] })),
    periods: periods.map((p) => ({ id: p.id, name: p.name, startTime: p.startTime, endTime: p.endTime, isBreak: p.isBreak })),
    subjects: subjects.map((s) => ({ id: s.id, name: s.name, code: s.code })),
    staff: staff.map((s) => ({
      id: s.id,
      name: `${s.firstName} ${s.lastName}`,
      employeeId: s.employeeId,
      subjectIds: s.subjects.map((x) => x.subjectId),
      teaching: teaching.has(s.id),
    })),
    rooms: rooms.map((r) => ({ id: r.id, name: r.name })),
    plans,
  };
}
