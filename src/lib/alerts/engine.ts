import "server-only";

import { prisma } from "@/lib/db";
import { notifyGuardiansOfStudents, notifyUsers } from "@/lib/notifications";
import { outstandingAmount } from "@/lib/fees";
import { getAlertThresholds, type AlertThresholds } from "./settings";
import { CONCERN_ALERT_COUNT, CONCERN_ALERT_WINDOW_DAYS } from "@/lib/conduct";
import type { MessageLocalization } from "@/lib/messaging/languages";
import type { AlertSeverity, AlertType, NotificationCategory } from "@prisma/client";

const ATTENDANCE_WINDOW_DAYS = 30;
const ATTENDANCE_MIN_MARKED_DAYS = 5;
const ABSENCE_LOOKBACK_DAYS = 30;
const RESOLVED_TASK_STATUSES = ["APPROVED", "REJECTED", "DONE"] as const;

type Finding = {
  localization?: MessageLocalization;
  type: AlertType;
  severity: AlertSeverity;
  title: string;
  message: string;
  dedupeKey: string;
  studentId?: string;
  staffId?: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  href?: string;
  /** Staff users to notify in-app. */
  recipientUserIds?: string[];
  /** When set, this student's guardians are notified (category FEES) instead of/in addition to staff. */
  guardianStudentId?: string;
  notificationCategory?: NotificationCategory;
  /** Return true to re-notify an already-open alert (reminder schedule). */
  shouldRemind?: (existing: { reminderCount: number; lastNotifiedAt: Date | null }) => boolean;
};

export type ScanSummary = { created: number; reopened: number; reminded: number; resolved: number };

function startOfToday() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function daysBefore(from: Date, days: number) {
  const d = new Date(from);
  d.setUTCDate(d.getUTCDate() - days);
  return d;
}

async function coordinatorUserIds(schoolId: string): Promise<string[]> {
  const coordinators = await prisma.user.findMany({
    where: { schoolId, isActive: true, role: "ACADEMIC_COORDINATOR" },
    select: { id: true },
  });
  if (coordinators.length > 0) return coordinators.map((u) => u.id);
  // No coordinator on staff: escalate to school leadership instead of dropping the alert.
  const leaders = await prisma.user.findMany({
    where: { schoolId, isActive: true, role: { in: ["PRINCIPAL", "VICE_PRINCIPAL"] } },
    select: { id: true },
  });
  return leaders.map((u) => u.id);
}

async function notifyFinding(schoolId: string, finding: Finding) {
  const category = finding.notificationCategory ?? "ALERT";
  if (finding.recipientUserIds?.length) {
    await notifyUsers({
      schoolId,
      category,
      title: finding.title,
      body: finding.message,
      userIds: finding.recipientUserIds,
      relatedEntityType: finding.relatedEntityType,
      relatedEntityId: finding.relatedEntityId,
    });
  }
  if (finding.guardianStudentId) {
    await notifyGuardiansOfStudents({
      schoolId,
      category: "FEES",
      title: finding.title,
      body: finding.message,
      studentIds: [finding.guardianStudentId],
      localization: finding.localization,
      relatedEntityType: finding.relatedEntityType,
      relatedEntityId: finding.relatedEntityId,
    });
  }
}

/**
 * Reconciles one alert type against the conditions just detected: creates or
 * reopens alerts (notifying recipients once), re-notifies on a reminder
 * schedule when a finding asks for it, and — when `resolveMissing` is set —
 * closes open alerts whose condition no longer holds.
 */
async function applyFindings(
  schoolId: string,
  type: AlertType,
  findings: Finding[],
  resolveMissing: boolean
): Promise<ScanSummary> {
  const summary: ScanSummary = { created: 0, reopened: 0, reminded: 0, resolved: 0 };
  const existing = await prisma.alert.findMany({ where: { schoolId, type } });
  const byKey = new Map(existing.map((a) => [a.dedupeKey, a]));
  const now = new Date();

  for (const finding of findings) {
    const prior = byKey.get(finding.dedupeKey);
    const data = {
      severity: finding.severity,
      title: finding.title,
      message: finding.message,
      studentId: finding.studentId ?? null,
      staffId: finding.staffId ?? null,
      relatedEntityType: finding.relatedEntityType ?? null,
      relatedEntityId: finding.relatedEntityId ?? null,
      href: finding.href ?? null,
    };

    if (!prior) {
      await prisma.alert.create({
        data: { schoolId, type, dedupeKey: finding.dedupeKey, ...data, reminderCount: 1, lastNotifiedAt: now },
      });
      await notifyFinding(schoolId, finding);
      summary.created++;
    } else if (prior.status === "RESOLVED") {
      await prisma.alert.update({
        where: { id: prior.id },
        data: { ...data, status: "OPEN", resolvedAt: null, reminderCount: 1, lastNotifiedAt: now },
      });
      await notifyFinding(schoolId, finding);
      summary.reopened++;
    } else if (finding.shouldRemind?.({ reminderCount: prior.reminderCount, lastNotifiedAt: prior.lastNotifiedAt })) {
      await prisma.alert.update({
        where: { id: prior.id },
        data: { ...data, reminderCount: prior.reminderCount + 1, lastNotifiedAt: now },
      });
      await notifyFinding(schoolId, finding);
      summary.reminded++;
    } else {
      await prisma.alert.update({ where: { id: prior.id }, data });
    }
  }

  if (resolveMissing) {
    const activeKeys = new Set(findings.map((f) => f.dedupeKey));
    const stale = existing.filter((a) => a.status === "OPEN" && !activeKeys.has(a.dedupeKey));
    if (stale.length > 0) {
      await prisma.alert.updateMany({
        where: { id: { in: stale.map((a) => a.id) } },
        data: { status: "RESOLVED", resolvedAt: now },
      });
      summary.resolved += stale.length;
    }
  }

  return summary;
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

async function detectLowAttendance(schoolId: string, t: AlertThresholds, today: Date): Promise<Finding[]> {
  const rows = await prisma.studentAttendance.groupBy({
    by: ["studentId", "status"],
    where: { schoolId, date: { gte: daysBefore(today, ATTENDANCE_WINDOW_DAYS - 1), lte: today } },
    _count: true,
  });

  const perStudent = new Map<string, { present: number; marked: number }>();
  for (const r of rows) {
    const e = perStudent.get(r.studentId) ?? { present: 0, marked: 0 };
    e.marked += r._count;
    if (r.status === "PRESENT") e.present += r._count;
    perStudent.set(r.studentId, e);
  }

  const flagged = [...perStudent.entries()]
    .filter(([, e]) => e.marked >= ATTENDANCE_MIN_MARKED_DAYS && (e.present / e.marked) * 100 < t.attendanceThresholdPct)
    .map(([studentId, e]) => ({ studentId, pct: Math.round((e.present / e.marked) * 100) }));
  if (flagged.length === 0) return [];

  const students = await prisma.student.findMany({
    where: { schoolId, status: "ACTIVE", id: { in: flagged.map((f) => f.studentId) } },
    include: { class: true, section: { include: { classTeacher: { select: { userId: true } } } } },
  });
  const pctById = new Map(flagged.map((f) => [f.studentId, f.pct]));

  return students.map((s) => {
    const pct = pctById.get(s.id) ?? 0;
    const teacherUserId = s.section.classTeacher?.userId;
    return {
      type: "LOW_ATTENDANCE",
      severity: pct < 50 ? "CRITICAL" : "WARNING",
      title: "Low attendance",
      message: `${s.firstName} ${s.lastName} (${s.class.name} ${s.section.name}) has ${pct}% attendance over the last ${ATTENDANCE_WINDOW_DAYS} days, below the ${t.attendanceThresholdPct}% threshold.`,
      dedupeKey: `low-attendance:${s.id}`,
      studentId: s.id,
      relatedEntityType: "Student",
      relatedEntityId: s.id,
      href: `/students/${s.id}`,
      recipientUserIds: teacherUserId ? [teacherUserId] : [],
    } satisfies Finding;
  });
}

/** Consecutive most-recent marked days on which the student was ABSENT. */
function absenceStreak(recordsNewestFirst: { status: string }[]): number {
  let streak = 0;
  for (const r of recordsNewestFirst) {
    if (r.status !== "ABSENT") break;
    streak++;
  }
  return streak;
}

async function detectRepeatedAbsence(
  schoolId: string,
  t: AlertThresholds,
  today: Date,
  onlyStudentIds?: string[]
): Promise<Finding[]> {
  const records = await prisma.studentAttendance.findMany({
    where: {
      schoolId,
      date: { gte: daysBefore(today, ABSENCE_LOOKBACK_DAYS), lte: today },
      ...(onlyStudentIds ? { studentId: { in: onlyStudentIds } } : {}),
    },
    orderBy: { date: "desc" },
    select: { studentId: true, status: true },
  });

  const perStudent = new Map<string, { status: string }[]>();
  for (const r of records) {
    const list = perStudent.get(r.studentId) ?? [];
    list.push(r);
    perStudent.set(r.studentId, list);
  }

  const flagged = [...perStudent.entries()]
    .map(([studentId, list]) => ({ studentId, streak: absenceStreak(list) }))
    .filter((f) => f.streak >= t.repeatedAbsenceDays);
  if (flagged.length === 0) return [];

  const [students, coordinators] = await Promise.all([
    prisma.student.findMany({
      where: { schoolId, status: "ACTIVE", id: { in: flagged.map((f) => f.studentId) } },
      include: { class: true, section: { include: { classTeacher: { select: { userId: true } } } } },
    }),
    coordinatorUserIds(schoolId),
  ]);
  const streakById = new Map(flagged.map((f) => [f.studentId, f.streak]));

  return students.map((s) => {
    const streak = streakById.get(s.id) ?? 0;
    const teacherUserId = s.section.classTeacher?.userId;
    return {
      type: "REPEATED_ABSENCE",
      severity: streak >= t.repeatedAbsenceDays * 2 ? "CRITICAL" : "WARNING",
      title: "Repeated absence",
      message: `${s.firstName} ${s.lastName} (${s.class.name} ${s.section.name}) has been absent for ${streak} consecutive school days.`,
      dedupeKey: `repeated-absence:${s.id}`,
      studentId: s.id,
      relatedEntityType: "Student",
      relatedEntityId: s.id,
      href: `/students/${s.id}`,
      recipientUserIds: [...coordinators, ...(teacherUserId ? [teacherUserId] : [])],
    } satisfies Finding;
  });
}

async function detectOverdueFees(schoolId: string, t: AlertThresholds, today: Date): Promise<Finding[]> {
  const items = await prisma.studentFeeItem.findMany({
    where: { schoolId, status: { in: ["PENDING", "PARTIAL", "OVERDUE"] }, dueDate: { lt: today } },
    select: {
      studentId: true,
      dueDate: true,
      amount: true,
      concessionAmount: true,
      lateFeeAmount: true,
      paidAmount: true,
    },
  });

  const perStudent = new Map<string, { total: number; count: number; oldest: Date }>();
  for (const item of items) {
    const balance = outstandingAmount(item);
    if (balance <= 0) continue;
    const e = perStudent.get(item.studentId) ?? { total: 0, count: 0, oldest: item.dueDate };
    e.total += balance;
    e.count += 1;
    if (item.dueDate < e.oldest) e.oldest = item.dueDate;
    perStudent.set(item.studentId, e);
  }
  if (perStudent.size === 0) return [];

  const students = await prisma.student.findMany({
    where: { schoolId, status: "ACTIVE", id: { in: [...perStudent.keys()] } },
    include: { class: true, section: true },
  });

  return students.map((s) => {
    const e = perStudent.get(s.id)!;
    const daysOverdue = Math.floor((today.getTime() - e.oldest.getTime()) / 86_400_000);
    const amount = `₹${Math.round(e.total).toLocaleString("en-IN")}`;
    return {
      type: "FEE_OVERDUE",
      severity: daysOverdue > 30 ? "CRITICAL" : "WARNING",
      title: "Fee overdue",
      message: `${amount} is overdue for ${s.firstName} ${s.lastName} (${s.class.name} ${s.section.name}) across ${e.count} installment${e.count === 1 ? "" : "s"}, oldest ${daysOverdue} day${daysOverdue === 1 ? "" : "s"} past due.`,
      dedupeKey: `fee-overdue:${s.id}`,
      studentId: s.id,
      relatedEntityType: "Student",
      relatedEntityId: s.id,
      href: `/fees/students/${s.id}`,
      guardianStudentId: s.id,
      localization: { key: "feeOverdue", params: { studentName: `${s.firstName} ${s.lastName}`, amount, date: e.oldest.toLocaleDateString("en-IN", { timeZone: "UTC" }) } },
      shouldRemind: ({ reminderCount, lastNotifiedAt }) =>
        reminderCount < t.feeReminderMaxCount &&
        (!lastNotifiedAt || lastNotifiedAt <= daysBefore(new Date(), t.feeReminderIntervalDays)),
    } satisfies Finding;
  });
}

async function detectOverdueTasks(schoolId: string, today: Date): Promise<Finding[]> {
  const tasks = await prisma.task.findMany({
    where: {
      schoolId,
      assignedToId: { not: null },
      dueDate: { lt: today },
      status: { notIn: [...RESOLVED_TASK_STATUSES] },
    },
    include: { assignedTo: { include: { staff: { select: { id: true, firstName: true, lastName: true } } } } },
  });
  if (tasks.length === 0) return [];

  const coordinators = await coordinatorUserIds(schoolId);
  return tasks.map((task) => {
    const staff = task.assignedTo?.staff;
    const assignee = staff ? `${staff.firstName} ${staff.lastName}` : (task.assignedTo?.email ?? "Unassigned");
    return {
      type: "TASK_OVERDUE",
      severity: task.priority === "URGENT" || task.priority === "HIGH" ? "CRITICAL" : "WARNING",
      title: "Task overdue",
      message: `"${task.title}" assigned to ${assignee} was due ${task.dueDate!.toLocaleDateString("en-IN")}.`,
      dedupeKey: `task-overdue:${task.id}`,
      staffId: staff?.id,
      relatedEntityType: "Task",
      relatedEntityId: task.id,
      href: "/tasks",
      recipientUserIds: coordinators,
    } satisfies Finding;
  });
}

async function detectSyllabusBehind(schoolId: string, today: Date, academicYearId: string | null): Promise<Finding[]> {
  if (!academicYearId) return [];
  const units = await prisma.syllabusUnit.findMany({
    where: { schoolId, academicYearId, targetDate: { lt: today }, topics: { some: { isCompleted: false } } },
    include: { class: true, subject: true, topics: { select: { isCompleted: true } } },
  });
  if (units.length === 0) return [];

  const grouped = new Map<string, { className: string; subjectName: string; pending: number; units: number; classId: string; subjectId: string }>();
  for (const unit of units) {
    const key = `${unit.classId}:${unit.subjectId}`;
    const e = grouped.get(key) ?? {
      className: unit.class.name,
      subjectName: unit.subject.name,
      pending: 0,
      units: 0,
      classId: unit.classId,
      subjectId: unit.subjectId,
    };
    e.pending += unit.topics.filter((t) => !t.isCompleted).length;
    e.units += 1;
    grouped.set(key, e);
  }

  const coordinators = await coordinatorUserIds(schoolId);
  return [...grouped.entries()].map(([key, e]) => ({
    type: "SYLLABUS_BEHIND",
    severity: e.units >= 3 ? "CRITICAL" : "WARNING",
    title: "Syllabus behind schedule",
    message: `${e.className} ${e.subjectName}: ${e.pending} topic${e.pending === 1 ? "" : "s"} still pending across ${e.units} unit${e.units === 1 ? "" : "s"} past their target date.`,
    dedupeKey: `syllabus-behind:${key}`,
    relatedEntityType: "SyllabusUnit",
    href: "/academics",
    recipientUserIds: coordinators,
  } satisfies Finding));
}

async function detectExamDrops(
  schoolId: string,
  t: AlertThresholds,
  academicYearId: string | null
): Promise<Finding[]> {
  if (!academicYearId) return [];
  const exams = await prisma.exam.findMany({
    where: { schoolId, academicYearId, status: "COMPLETED" },
    orderBy: { endDate: "desc" },
    take: 2,
  });
  if (exams.length < 2) return [];
  const [latest, previous] = exams;

  const marks = await prisma.examMark.findMany({
    where: {
      schoolId,
      isAbsent: false,
      marksObtained: { not: null },
      examSubject: { examId: { in: [latest.id, previous.id] } },
    },
    select: {
      marksObtained: true,
      examSubject: {
        select: {
          examId: true,
          classId: true,
          subjectId: true,
          maxMarks: true,
          class: { select: { name: true } },
          subject: { select: { name: true } },
        },
      },
    },
  });

  type Agg = { latestSum: number; latestN: number; prevSum: number; prevN: number; className: string; subjectName: string; classId: string; subjectId: string };
  const groups = new Map<string, Agg>();
  for (const m of marks) {
    const es = m.examSubject;
    const key = `${es.classId}:${es.subjectId}`;
    const g = groups.get(key) ?? {
      latestSum: 0, latestN: 0, prevSum: 0, prevN: 0,
      className: es.class.name, subjectName: es.subject.name, classId: es.classId, subjectId: es.subjectId,
    };
    const pct = (Number(m.marksObtained) / Number(es.maxMarks)) * 100;
    if (es.examId === latest.id) { g.latestSum += pct; g.latestN += 1; } else { g.prevSum += pct; g.prevN += 1; }
    groups.set(key, g);
  }

  const dropped = [...groups.entries()]
    .filter(([, g]) => g.latestN > 0 && g.prevN > 0)
    .map(([key, g]) => ({ key, g, drop: g.prevSum / g.prevN - g.latestSum / g.latestN, latestAvg: g.latestSum / g.latestN }))
    .filter((d) => d.drop >= t.examDropPoints);
  if (dropped.length === 0) return [];

  const [coordinators, staffSubjects] = await Promise.all([
    coordinatorUserIds(schoolId),
    prisma.staffSubject.findMany({
      where: { subjectId: { in: [...new Set(dropped.map((d) => d.g.subjectId))] }, staff: { schoolId } },
      select: { subjectId: true, staff: { select: { userId: true } } },
    }),
  ]);

  return dropped.map(({ key, g, drop, latestAvg }) => ({
    type: "EXAM_DROP",
    severity: drop >= t.examDropPoints * 2 ? "CRITICAL" : "WARNING",
    title: "Exam performance drop",
    message: `${g.className} ${g.subjectName} averaged ${Math.round(latestAvg)}% in ${latest.name}, down ${Math.round(drop)} points from ${previous.name}.`,
    dedupeKey: `exam-drop:${latest.id}:${key}`,
    relatedEntityType: "Exam",
    relatedEntityId: latest.id,
    href: `/exams/${latest.id}`,
    recipientUserIds: [
      ...coordinators,
      ...staffSubjects.filter((s) => s.subjectId === g.subjectId).map((s) => s.staff.userId),
    ],
  } satisfies Finding));
}

/**
 * Students whose conduct log needs a closer look: several concerns in the
 * last month, or a serious one still open. Goes to the class teacher and the
 * coordinator; parents are never notified from here.
 */
async function detectBehaviourConcerns(schoolId: string, today: Date): Promise<Finding[]> {
  const since = daysBefore(today, CONCERN_ALERT_WINDOW_DAYS);
  const concerns = await prisma.conductRecord.findMany({
    where: { schoolId, kind: "CONCERN", OR: [{ occurredOn: { gte: since } }, { severity: "HIGH", status: "OPEN" }], student: { status: "ACTIVE" } },
    select: {
      studentId: true,
      severity: true,
      status: true,
      occurredOn: true,
      student: { select: { firstName: true, lastName: true, class: { select: { name: true } }, section: { select: { name: true, classTeacher: { select: { userId: true } } } } } },
    },
  });
  if (concerns.length === 0) return [];

  const byStudent = new Map<string, typeof concerns>();
  for (const c of concerns) byStudent.set(c.studentId, [...(byStudent.get(c.studentId) ?? []), c]);

  const flagged = [...byStudent.entries()].filter(([, list]) => {
    const recent = list.filter((c) => c.occurredOn >= since).length;
    return recent >= CONCERN_ALERT_COUNT || list.some((c) => c.severity === "HIGH" && c.status === "OPEN");
  });
  if (flagged.length === 0) return [];
  const coordinators = await coordinatorUserIds(schoolId);

  return flagged.map(([studentId, list]) => {
    const st = list[0].student;
    const recent = list.filter((c) => c.occurredOn >= since).length;
    const seriousOpen = list.filter((c) => c.severity === "HIGH" && c.status === "OPEN").length;
    const parts = [recent ? `${recent} concern${recent === 1 ? "" : "s"} logged in the last ${CONCERN_ALERT_WINDOW_DAYS} days` : null, seriousOpen ? `${seriousOpen} serious concern${seriousOpen === 1 ? "" : "s"} still open` : null].filter(Boolean);
    return {
      type: "BEHAVIOUR_CONCERN",
      severity: seriousOpen || recent >= CONCERN_ALERT_COUNT * 2 ? "CRITICAL" : "WARNING",
      title: "Behaviour concern",
      message: `${st.firstName} ${st.lastName} (${st.class.name}-${st.section.name}): ${parts.join(", ")}.`,
      dedupeKey: `behaviour:${studentId}`,
      studentId,
      relatedEntityType: "Student",
      relatedEntityId: studentId,
      href: `/conduct?student=${studentId}`,
      recipientUserIds: [...coordinators, ...(st.section.classTeacher ? [st.section.classTeacher.userId] : [])],
    } satisfies Finding;
  });
}

// ---------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------

async function currentAcademicYearId(schoolId: string): Promise<string | null> {
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { currentAcademicYearId: true } });
  if (school?.currentAcademicYearId) return school.currentAcademicYearId;
  const latest = await prisma.academicYear.findFirst({ where: { schoolId }, orderBy: { startDate: "desc" }, select: { id: true } });
  return latest?.id ?? null;
}

function mergeSummaries(list: ScanSummary[]): ScanSummary {
  return list.reduce(
    (acc, s) => ({
      created: acc.created + s.created,
      reopened: acc.reopened + s.reopened,
      reminded: acc.reminded + s.reminded,
      resolved: acc.resolved + s.resolved,
    }),
    { created: 0, reopened: 0, reminded: 0, resolved: 0 }
  );
}

/** Full rule scan for one school. Safe to run repeatedly — alerts are deduplicated. */
export async function runAlertScan(schoolId: string): Promise<ScanSummary> {
  const today = startOfToday();
  const [thresholds, academicYearId] = await Promise.all([getAlertThresholds(schoolId), currentAcademicYearId(schoolId)]);

  const [lowAttendance, repeatedAbsence, fees, tasks, syllabus, exams] = await Promise.all([
    detectLowAttendance(schoolId, thresholds, today),
    detectRepeatedAbsence(schoolId, thresholds, today),
    detectOverdueFees(schoolId, thresholds, today),
    detectOverdueTasks(schoolId, today),
    detectSyllabusBehind(schoolId, today, academicYearId),
    detectExamDrops(schoolId, thresholds, academicYearId),
  ]);
  const behaviour = await detectBehaviourConcerns(schoolId, today);

  const summaries: ScanSummary[] = [];
  summaries.push(await applyFindings(schoolId, "LOW_ATTENDANCE", lowAttendance, true));
  summaries.push(await applyFindings(schoolId, "REPEATED_ABSENCE", repeatedAbsence, true));
  summaries.push(await applyFindings(schoolId, "FEE_OVERDUE", fees, true));
  summaries.push(await applyFindings(schoolId, "TASK_OVERDUE", tasks, true));
  summaries.push(await applyFindings(schoolId, "SYLLABUS_BEHIND", syllabus, true));
  summaries.push(await applyFindings(schoolId, "EXAM_DROP", exams, true));
  summaries.push(await applyFindings(schoolId, "BEHAVIOUR_CONCERN", behaviour, true));
  return mergeSummaries(summaries);
}

/**
 * Event-driven hook: called right after attendance is saved with absences.
 * Re-evaluates the repeated-absence counter for just those students and
 * alerts the coordinator the moment the threshold is reached, instead of
 * waiting for the next scheduled scan.
 */
export async function handleAbsencesRecorded(schoolId: string, studentIds: string[]): Promise<void> {
  if (studentIds.length === 0) return;
  const thresholds = await getAlertThresholds(schoolId);
  const findings = await detectRepeatedAbsence(schoolId, thresholds, startOfToday(), studentIds);
  await applyFindings(schoolId, "REPEATED_ABSENCE", findings, false);
}
