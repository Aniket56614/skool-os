import "server-only";

import { prisma } from "@/lib/db";

/**
 * Gaps in a school's records that usually mean it's struggling to set up or
 * keep up: students no parent can be reached for, classes with no class
 * teacher, subjects nobody teaches. Each check is one count.
 */

export type QualityCheck = {
  key: string;
  label: string;
  count: number;
  /** Out of how many, for the "12 of 340" wording. */
  of: number;
  /** Why it matters, and what the school should do. */
  hint: string;
};

export async function dataQuality(schoolId: string): Promise<QualityCheck[]> {
  const active = { schoolId, status: "ACTIVE" as const };
  const [students, noGuardian, sections, noClassTeacher, subjects, untaught, staff, noPhone] = await Promise.all([
    prisma.student.count({ where: active }),
    prisma.student.count({ where: { ...active, guardians: { none: {} } } }),
    prisma.section.count({ where: { schoolId } }),
    prisma.section.count({ where: { schoolId, classTeacherId: null } }),
    prisma.subject.count({ where: { schoolId } }),
    prisma.subject.count({ where: { schoolId, staff: { none: {} } } }),
    prisma.staff.count({ where: { schoolId, employmentStatus: "ACTIVE" } }),
    prisma.staff.count({ where: { schoolId, employmentStatus: "ACTIVE", OR: [{ phone: null }, { phone: "" }] } }),
  ]);
  return [
    {
      key: "no-guardian",
      label: "Students with no parent linked",
      count: noGuardian,
      of: students,
      hint: "Absence alerts, fee reminders and messages have no one to go to. Add parents from each student's page or re-import.",
    },
    {
      key: "no-class-teacher",
      label: "Sections with no class teacher",
      count: noClassTeacher,
      of: sections,
      hint: "Attendance and report-card remarks fall to the admin. Assign one under School Setup → Classes.",
    },
    {
      key: "untaught",
      label: "Subjects no teacher is assigned to",
      count: untaught,
      of: subjects,
      hint: "Marks entry and the timetable can't find a teacher. Assign subjects on each staff member's page.",
    },
    {
      key: "staff-no-phone",
      label: "Active staff with no phone number",
      count: noPhone,
      of: staff,
      hint: "They can't be reached for cover or leave. Add numbers on the Staff page.",
    },
  ];
}
