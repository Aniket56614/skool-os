"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { notifyGuardiansOfStudents } from "@/lib/notifications";
import { handleAbsencesRecorded } from "@/lib/alerts/engine";
import { revalidatePath } from "next/cache";
import {
  markStaffAttendanceSchema,
  markStudentAttendanceSchema,
  type MarkStaffAttendanceInput,
  type MarkStudentAttendanceInput,
} from "@/lib/validations/attendance";
import {
  parseAttendanceStatus,
  parseImportDate,
  todayUtc,
  type ImportResult,
  type ImportSkip,
} from "@/lib/import";
import type { AttendanceStatus } from "@prisma/client";
import { auditRows, recordAudit, type AuditChange } from "@/lib/audit";
import type { ActionResult } from "./auth";

/** "35 present, 3 absent" for a batch of attendance entries. */
function statusSummary(entries: { status: AttendanceStatus }[]): string {
  const counts = new Map<AttendanceStatus, number>();
  for (const e of entries) counts.set(e.status, (counts.get(e.status) ?? 0) + 1);
  return [...counts].map(([status, n]) => `${n} ${status.toLowerCase().replace("_", " ")}`).join(", ");
}

/**
 * Attendance is saved a whole register at a time, so it is audited as one
 * summary row per save plus one row per person whose existing mark was
 * changed — corrections are what an audit needs to surface, not every
 * first-time "present".
 */
function attendanceChanges(
  entityType: "StudentAttendance" | "StaffAttendance",
  register: string,
  saved: { personId: string; status: AttendanceStatus; remarks?: string | null }[],
  previous: { id: string; personId: string; status: AttendanceStatus; remarks: string | null }[],
  nameById: Map<string, string>
): AuditChange[] {
  if (saved.length === 0) return [];
  const previousByPerson = new Map(previous.map((r) => [r.personId, r]));
  const corrections: AuditChange[] = [];
  for (const entry of saved) {
    const prev = previousByPerson.get(entry.personId);
    if (!prev) continue;
    corrections.push({
      action: "UPDATE",
      entityType,
      entityId: prev.id,
      entityLabel: `${nameById.get(entry.personId) ?? entry.personId} — ${register}`,
      before: { status: prev.status, remarks: prev.remarks },
      after: { status: entry.status, remarks: entry.remarks ?? null },
    });
  }
  return [
    {
      action: previous.length > 0 ? "UPDATE" : "CREATE",
      entityType,
      entityLabel: register,
      description: `Saved attendance for ${saved.length}: ${statusSummary(saved)}`,
    },
    ...corrections,
  ];
}

export async function markStudentAttendance(input: MarkStudentAttendanceInput): Promise<ActionResult> {
  const session = await assertPermission("attendance.student.mark");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = markStudentAttendanceSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { sectionId, date, entries } = parsed.data;

  const section = await prisma.section.findFirst({ where: { id: sectionId, schoolId: session.schoolId } });
  if (!section) return { error: "Section not found." };

  // A plain Teacher may only mark attendance for a section they are the
  // class teacher of. Admin-tier roles can mark any section in the school.
  if (session.role === "TEACHER" && section.classTeacherId !== session.staffId) {
    return { error: "You can only mark attendance for your own class." };
  }

  const dateOnly = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));

  // Teachers may only mark/edit attendance for today or yesterday (a short
  // grace window to fix same-day mistakes); admin-tier roles can edit any date.
  if (session.role === "TEACHER") {
    const today = new Date();
    const todayOnly = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    const yesterdayOnly = new Date(todayOnly);
    yesterdayOnly.setUTCDate(yesterdayOnly.getUTCDate() - 1);
    if (dateOnly.getTime() !== todayOnly.getTime() && dateOnly.getTime() !== yesterdayOnly.getTime()) {
      return { error: "You can only mark or edit attendance for today or yesterday." };
    }

    // A class has one register per day. Once it is saved, a teacher may keep
    // correcting it unless the school admin has turned teacher edits off.
    const [school, alreadySaved] = await Promise.all([
      prisma.school.findUnique({ where: { id: session.schoolId }, select: { teachersCanEditAttendance: true } }),
      // Approved leave pre-fills LEAVE rows; those alone don't mean the register was taken.
      prisma.studentAttendance.findFirst({ where: { sectionId, date: dateOnly, status: { not: "LEAVE" } }, select: { id: true } }),
    ]);
    if (alreadySaved && !school?.teachersCanEditAttendance) {
      return { error: "Attendance for this class is already saved. Ask your school admin to make changes." };
    }
  }

  const studentIds = entries.map((e) => e.studentId);
  const validStudents = await prisma.student.findMany({
    where: { id: { in: studentIds }, sectionId, schoolId: session.schoolId },
    select: { id: true, firstName: true, lastName: true },
  });
  const validIds = new Set(validStudents.map((s) => s.id));
  const validEntries = entries.filter((e) => validIds.has(e.studentId));

  const previous = await prisma.studentAttendance.findMany({
    where: { date: dateOnly, studentId: { in: validEntries.map((e) => e.studentId) } },
    select: { id: true, studentId: true, status: true, remarks: true },
  });
  const changes = attendanceChanges(
    "StudentAttendance",
    `Section ${section.name}, ${dateOnly.toLocaleDateString("en-IN", { timeZone: "UTC" })}`,
    validEntries.map((e) => ({ personId: e.studentId, status: e.status, remarks: e.remarks })),
    previous.map((r) => ({ ...r, personId: r.studentId })),
    new Map(validStudents.map((s) => [s.id, `${s.firstName} ${s.lastName}`]))
  );

  await prisma.$transaction([
    ...validEntries.map((entry) =>
        prisma.studentAttendance.upsert({
          where: { studentId_date: { studentId: entry.studentId, date: dateOnly } },
          create: {
            schoolId: session.schoolId!,
            studentId: entry.studentId,
            sectionId,
            date: dateOnly,
            status: entry.status,
            remarks: entry.remarks,
            markedById: session.userId,
          },
          update: {
            status: entry.status,
            remarks: entry.remarks,
            markedById: session.userId,
            markedAt: new Date(),
          },
        })
      ),
    prisma.auditLog.createMany({ data: auditRows(session, changes) }),
  ]);

  const absentStudentIds = entries.filter((e) => validIds.has(e.studentId) && e.status === "ABSENT").map((e) => e.studentId);
  if (absentStudentIds.length > 0) {
    // Name the child: the message may reach a parent of two on WhatsApp/SMS, outside the app.
    const names = new Map(
      (await prisma.student.findMany({ where: { id: { in: absentStudentIds } }, select: { id: true, firstName: true } })).map((s) => [s.id, s.firstName])
    );
    for (const studentId of absentStudentIds) {
      await notifyGuardiansOfStudents({
        schoolId: session.schoolId,
        category: "ATTENDANCE",
        title: "Absence recorded",
        localization: { key: "absence", params: { studentName: names.get(studentId) ?? "Your child", date: dateOnly.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }) } },
        body: `${names.get(studentId) ?? "Your child"} was marked absent today (${dateOnly.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })}). If this is unexpected, please contact the class teacher.`,
        studentIds: [studentId],
        relatedEntityType: "StudentAttendance",
      });
    }
    // Alerting must never fail a successful attendance save.
    await handleAbsencesRecorded(session.schoolId, absentStudentIds).catch((err) =>
      console.error("[alerts] absence follow-up failed", err)
    );
  }

  revalidatePath("/attendance/students");
  return { success: "Attendance saved." };
}

export async function markStaffAttendance(input: MarkStaffAttendanceInput): Promise<ActionResult> {
  const session = await assertPermission("attendance.staff.mark");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = markStaffAttendanceSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { date, entries } = parsed.data;

  const dateOnly = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));

  // The staff register is saved once per day; after that only the school
  // admin can change it.
  if (session.role !== "SCHOOL_ADMIN") {
    const alreadySaved = await prisma.staffAttendance.findFirst({
      // Approved leave pre-fills LEAVE rows; those alone don't mean the register was taken.
      where: { schoolId: session.schoolId, date: dateOnly, status: { not: "LEAVE" } },
      select: { id: true },
    });
    if (alreadySaved) return { error: "Staff attendance for this day is already saved. Only the school admin can change it." };
  }

  const staffIds = entries.map((e) => e.staffId);
  const validStaff = await prisma.staff.findMany({
    where: { id: { in: staffIds }, schoolId: session.schoolId },
    select: { id: true, firstName: true, lastName: true },
  });
  const validIds = new Set(validStaff.map((s) => s.id));
  const validEntries = entries.filter((e) => validIds.has(e.staffId));

  const previous = await prisma.staffAttendance.findMany({
    where: { date: dateOnly, staffId: { in: validEntries.map((e) => e.staffId) } },
    select: { id: true, staffId: true, status: true, remarks: true },
  });
  const changes = attendanceChanges(
    "StaffAttendance",
    `Staff, ${dateOnly.toLocaleDateString("en-IN", { timeZone: "UTC" })}`,
    validEntries.map((e) => ({ personId: e.staffId, status: e.status, remarks: e.remarks })),
    previous.map((r) => ({ ...r, personId: r.staffId })),
    new Map(validStaff.map((s) => [s.id, `${s.firstName} ${s.lastName}`]))
  );

  await prisma.$transaction([
    ...validEntries.map((entry) =>
        prisma.staffAttendance.upsert({
          where: { staffId_date: { staffId: entry.staffId, date: dateOnly } },
          create: {
            schoolId: session.schoolId!,
            staffId: entry.staffId,
            date: dateOnly,
            status: entry.status,
            remarks: entry.remarks,
            markedById: session.userId,
          },
          update: {
            status: entry.status,
            remarks: entry.remarks,
            markedById: session.userId,
            markedAt: new Date(),
          },
        })
      ),
    prisma.auditLog.createMany({ data: auditRows(session, changes) }),
  ]);

  revalidatePath("/attendance/staff");
  return { success: "Attendance saved." };
}

// ---------------------------------------------------------------------------
// Bulk import of past attendance (moving in from paper registers / Excel)
// ---------------------------------------------------------------------------

/** One person's status on one day. `key` is the admission number (students) or employee ID (staff). */
export type AttendanceImportRow = { row: number; key: string; date: string; status: string; remarks?: string };

type ParsedEntry = { row: number; personId: string; sectionId?: string; date: Date; status: AttendanceStatus; remarks?: string };

/**
 * Validates rows and resolves each to a person. Later rows for the same
 * person+date win, matching how a corrected register cell would be read.
 */
function resolveAttendanceRows(
  rows: AttendanceImportRow[],
  people: Map<string, { id: string; sectionId?: string }>,
  keyLabel: string
): { entries: ParsedEntry[]; skipped: ImportSkip[] } {
  const skipped: ImportSkip[] = [];
  const byPersonDate = new Map<string, ParsedEntry>();
  const today = todayUtc();

  for (const r of rows) {
    const person = people.get(r.key.trim().toLowerCase());
    if (!person) {
      skipped.push({ row: r.row, reason: `${keyLabel} "${r.key}" not found` });
      continue;
    }
    const date = parseImportDate(r.date);
    if (!date) {
      skipped.push({ row: r.row, reason: `Invalid date "${r.date}"` });
      continue;
    }
    if (date > today) {
      skipped.push({ row: r.row, reason: `${r.date} is in the future` });
      continue;
    }
    const status = parseAttendanceStatus(r.status);
    if (!status) {
      skipped.push({ row: r.row, reason: `Unknown status "${r.status}" on ${r.date} (use P, A, LT, HD or LV)` });
      continue;
    }
    byPersonDate.set(`${person.id}:${date.getTime()}`, {
      row: r.row,
      personId: person.id,
      sectionId: person.sectionId,
      date,
      status,
      remarks: r.remarks?.trim() || undefined,
    });
  }
  return { entries: [...byPersonDate.values()], skipped };
}

/** Groups entries by date so each day can be replaced with one deleteMany + createMany. */
function groupByDate(entries: ParsedEntry[]): Map<number, ParsedEntry[]> {
  const groups = new Map<number, ParsedEntry[]>();
  for (const e of entries) {
    const list = groups.get(e.date.getTime()) ?? [];
    list.push(e);
    groups.set(e.date.getTime(), list);
  }
  return groups;
}

/**
 * Imports historical student attendance. Existing records for the same
 * student and day are overwritten. Unlike marking attendance live, this
 * never notifies guardians or raises absence alerts: the absences are old,
 * and messaging parents about last term would be confusing.
 */
export async function importStudentAttendance(rows: AttendanceImportRow[]): Promise<ImportResult> {
  const session = await assertPermission("attendance.student.mark");
  if (!session.schoolId) throw new Error("No school context.");
  // Teachers are limited to today/yesterday when marking; bulk back-filling is admin-only.
  if (session.role === "TEACHER") throw new Error("Only school admins can import past attendance.");
  const schoolId = session.schoolId;

  const keys = [...new Set(rows.map((r) => r.key.trim()))];
  const students = await prisma.student.findMany({
    where: { schoolId, admissionNumber: { in: keys, mode: "insensitive" } },
    select: { id: true, admissionNumber: true, sectionId: true },
  });
  const people = new Map(students.map((s) => [s.admissionNumber.toLowerCase(), { id: s.id, sectionId: s.sectionId }]));
  const { entries, skipped } = resolveAttendanceRows(rows, people, "Admission number");

  await prisma.$transaction(
    [...groupByDate(entries)].flatMap(([time, group]) => [
      prisma.studentAttendance.deleteMany({
        where: { schoolId, date: new Date(time), studentId: { in: group.map((e) => e.personId) } },
      }),
      prisma.studentAttendance.createMany({
        data: group.map((e) => ({
          schoolId,
          studentId: e.personId,
          sectionId: e.sectionId!,
          date: e.date,
          status: e.status,
          remarks: e.remarks,
          markedById: session.userId,
        })),
      }),
    ])
  );
  if (entries.length > 0) {
    await recordAudit(session, {
      action: "CREATE",
      entityType: "StudentAttendance",
      entityLabel: "Attendance import",
      description: `Imported ${entries.length} student attendance record(s) across ${groupByDate(entries).size} day(s): ${statusSummary(entries)}`,
    });
  }

  revalidatePath("/attendance/students");
  return { imported: entries.length, skipped };
}

/** Imports historical staff attendance; existing records for the same person and day are overwritten. */
export async function importStaffAttendance(rows: AttendanceImportRow[]): Promise<ImportResult> {
  const session = await assertPermission("attendance.staff.mark");
  if (!session.schoolId) throw new Error("No school context.");
  const schoolId = session.schoolId;

  const keys = [...new Set(rows.map((r) => r.key.trim()))];
  const staff = await prisma.staff.findMany({
    where: { schoolId, employeeId: { in: keys, mode: "insensitive" } },
    select: { id: true, employeeId: true },
  });
  const people = new Map(staff.map((s) => [s.employeeId.toLowerCase(), { id: s.id }]));
  const resolved = resolveAttendanceRows(rows, people, "Employee ID");
  const skipped = resolved.skipped;
  let entries = resolved.entries;

  // Same rule as markStaffAttendance: a day's register that is already saved
  // can only be changed by the school admin, so others can't overwrite it here.
  if (session.role !== "SCHOOL_ADMIN" && entries.length > 0) {
    const saved = await prisma.staffAttendance.findMany({
      where: { schoolId, date: { in: [...groupByDate(entries).keys()].map((t) => new Date(t)) }, status: { not: "LEAVE" } },
      select: { date: true },
      distinct: ["date"],
    });
    const savedDays = new Set(saved.map((r) => r.date.getTime()));
    for (const e of entries) {
      if (!savedDays.has(e.date.getTime())) continue;
      skipped.push({
        row: e.row,
        reason: `${e.date.toLocaleDateString("en-IN", { timeZone: "UTC" })} is already saved; only the school admin can change it`,
      });
    }
    entries = entries.filter((e) => !savedDays.has(e.date.getTime()));
  }

  await prisma.$transaction(
    [...groupByDate(entries)].flatMap(([time, group]) => [
      prisma.staffAttendance.deleteMany({
        where: { schoolId, date: new Date(time), staffId: { in: group.map((e) => e.personId) } },
      }),
      prisma.staffAttendance.createMany({
        data: group.map((e) => ({
          schoolId,
          staffId: e.personId,
          date: e.date,
          status: e.status,
          remarks: e.remarks,
          markedById: session.userId,
        })),
      }),
    ])
  );
  if (entries.length > 0) {
    await recordAudit(session, {
      action: "CREATE",
      entityType: "StaffAttendance",
      entityLabel: "Attendance import",
      description: `Imported ${entries.length} staff attendance record(s) across ${groupByDate(entries).size} day(s): ${statusSummary(entries)}`,
    });
  }

  revalidatePath("/attendance/staff");
  return { imported: entries.length, skipped };
}
