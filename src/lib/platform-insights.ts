import "server-only";

import { prisma } from "@/lib/db";
import { schoolLimits, type SchoolSubscription } from "@/lib/plans";

/**
 * Platform-side signals about schools, computed for many schools at once with
 * grouped queries (a handful per call, never one per school, and at most a
 * few in parallel — the database pooler is small).
 */

const DAY = 86_400_000;

type Count = { schoolId: string; _count: { _all: number } };
const toMap = (rows: Count[]) => new Map(rows.map((r) => [r.schoolId, r._count._all]));
const scope = (ids?: string[]) => (ids ? { schoolId: { in: ids } } : {});

// ---------------------------------------------------------------------------
// Onboarding checklist
// ---------------------------------------------------------------------------

export const ONBOARDING_STEPS = [
  { key: "adminSignedIn", label: "School Admin has signed in" },
  { key: "classes", label: "Classes and sections set up" },
  { key: "subjects", label: "Subjects added" },
  { key: "staff", label: "Staff added" },
  { key: "students", label: "Students added" },
  { key: "timetable", label: "Timetable built" },
  { key: "fees", label: "Fee structures configured" },
  { key: "attendance", label: "First attendance marked" },
] as const;

export type OnboardingKey = (typeof ONBOARDING_STEPS)[number]["key"];
export type Onboarding = { done: Record<OnboardingKey, boolean>; completed: number; total: number };

export async function onboardingFor(schoolIds?: string[]): Promise<Map<string, Onboarding>> {
  const where = scope(schoolIds);
  const [admins, classes, subjects, staff] = await Promise.all([
    prisma.user.groupBy({ by: ["schoolId"], where: { ...where, role: "SCHOOL_ADMIN", lastLoginAt: { not: null } }, _count: { _all: true } }),
    prisma.schoolClass.groupBy({ by: ["schoolId"], where, _count: { _all: true } }),
    prisma.subject.groupBy({ by: ["schoolId"], where, _count: { _all: true } }),
    prisma.staff.groupBy({ by: ["schoolId"], where, _count: { _all: true } }),
  ]);
  const [students, timetable, fees, attendance] = await Promise.all([
    prisma.student.groupBy({ by: ["schoolId"], where, _count: { _all: true } }),
    prisma.timetableSlot.groupBy({ by: ["schoolId"], where, _count: { _all: true } }),
    prisma.feeStructure.groupBy({ by: ["schoolId"], where, _count: { _all: true } }),
    prisma.studentAttendance.groupBy({ by: ["schoolId"], where, _count: { _all: true } }),
  ]);
  const maps = {
    adminSignedIn: toMap(admins as Count[]),
    classes: toMap(classes),
    subjects: toMap(subjects),
    // The School Admin is a staff record too, so "staff added" means more than one.
    staff: new Map([...toMap(staff)].map(([k, v]) => [k, v - 1])),
    students: toMap(students),
    timetable: toMap(timetable),
    fees: toMap(fees),
    attendance: toMap(attendance),
  };
  const ids = schoolIds ?? (await prisma.school.findMany({ select: { id: true } })).map((s) => s.id);
  return new Map(
    ids.map((id) => {
      const done = Object.fromEntries(ONBOARDING_STEPS.map((s) => [s.key, (maps[s.key].get(id) ?? 0) > 0])) as Record<OnboardingKey, boolean>;
      return [id, { done, completed: Object.values(done).filter(Boolean).length, total: ONBOARDING_STEPS.length }];
    })
  );
}

// ---------------------------------------------------------------------------
// Health score
// ---------------------------------------------------------------------------

export type HealthLabel = "Healthy" | "Watch" | "At risk" | "New";
export type Health = {
  score: number;
  label: HealthLabel;
  parts: { logins: number; attendanceDays: number; feePayments: number; changes: number; activeUsers: number };
};

/** 0–100 from recent sign-ins, attendance, fee collection and data changes. */
export function healthScore(p: Health["parts"]): number {
  const loginRatio = p.activeUsers ? p.logins / p.activeUsers : 0;
  return Math.round(
    30 * Math.min(1, loginRatio / 0.3) + // 30% of users signing in weekly is healthy
      30 * Math.min(1, p.attendanceDays / 8) + // attendance on 8 of the last 14 days
      20 * Math.min(1, p.feePayments / 5) + // a few payments a month
      20 * Math.min(1, p.changes / 20) // ongoing record keeping
  );
}

export type HealthPart = {
  key: "logins" | "attendance" | "fees" | "changes";
  label: string;
  points: number;
  max: number;
  /** What was measured, in words. */
  detail: string;
  /** What a Super Admin could do about it; null when the part is at full marks. */
  suggestion: string | null;
};

/** The score split into its four parts, each with what it measured and, when it's short, a next step. */
export function healthBreakdown(p: Health["parts"]): HealthPart[] {
  const loginRatio = p.activeUsers ? p.logins / p.activeUsers : 0;
  const part = (key: HealthPart["key"], label: string, max: number, ratio: number, detail: string, suggestion: string): HealthPart => {
    const points = Math.round(max * Math.min(1, ratio));
    return { key, label, points, max, detail, suggestion: points >= max ? null : suggestion };
  };
  return [
    part(
      "logins",
      "People signing in",
      30,
      loginRatio / 0.3,
      `${p.logins} of ${p.activeUsers} users signed in this week (healthy: 30%)`,
      p.logins === 0
        ? "Nobody has signed in this week. Call the school admin; their password may need resetting."
        : "Few staff and parents sign in. Suggest the school shares logins with parents and turns on the daily summary."
    ),
    part(
      "attendance",
      "Attendance marked",
      30,
      p.attendanceDays / 8,
      `${p.attendanceDays} of the last 14 days (healthy: 8)`,
      p.attendanceDays === 0
        ? "No attendance in two weeks. Check teachers can mark registers and know where to find it."
        : "Attendance is patchy. Ask whether teachers mark on paper first; the phone roster takes a minute."
    ),
    part(
      "fees",
      "Fees collected",
      20,
      p.feePayments / 5,
      `${p.feePayments} payments recorded in 30 days (healthy: 5)`,
      p.feePayments === 0 ? "No fee payments recorded. Fee structures may not be set up yet, or fees are kept elsewhere." : "Only a few payments recorded. Offer help importing past payments."
    ),
    part(
      "changes",
      "Records kept up to date",
      20,
      p.changes / 20,
      `${p.changes} changes in 14 days (healthy: 20)`,
      "Little is being updated. A short check-in call often finds what's in the way."
    ),
  ];
}

export function healthLabel(score: number, createdAt: Date, now = Date.now()): HealthLabel {
  if (now - createdAt.getTime() < 14 * DAY) return "New";
  return score >= 70 ? "Healthy" : score >= 40 ? "Watch" : "At risk";
}

export async function healthFor(schools: { id: string; createdAt: Date }[]): Promise<Map<string, Health>> {
  const ids = schools.map((s) => s.id);
  const now = Date.now();
  const where = { schoolId: { in: ids } };
  const [activeUsers, logins, attendanceDays, feePayments, changes] = await Promise.all([
    prisma.user.groupBy({ by: ["schoolId"], where: { ...where, isActive: true }, _count: { _all: true } }),
    prisma.user.groupBy({ by: ["schoolId"], where: { ...where, isActive: true, lastLoginAt: { gte: new Date(now - 7 * DAY) } }, _count: { _all: true } }),
    prisma.studentAttendance.groupBy({ by: ["schoolId", "date"], where: { ...where, date: { gte: new Date(now - 14 * DAY) } } }),
    prisma.feePayment.groupBy({ by: ["schoolId"], where: { ...where, createdAt: { gte: new Date(now - 30 * DAY) } }, _count: { _all: true } }),
    prisma.auditLog.groupBy({ by: ["schoolId"], where: { ...where, createdAt: { gte: new Date(now - 14 * DAY) } }, _count: { _all: true } }),
  ]);
  const days = new Map<string, number>();
  for (const r of attendanceDays) days.set(r.schoolId, (days.get(r.schoolId) ?? 0) + 1);
  const users = toMap(activeUsers as Count[]);
  const login = toMap(logins as Count[]);
  const fees = toMap(feePayments);
  const audit = toMap(changes as Count[]);

  return new Map(
    schools.map((s) => {
      const parts = {
        activeUsers: users.get(s.id) ?? 0,
        logins: login.get(s.id) ?? 0,
        attendanceDays: days.get(s.id) ?? 0,
        feePayments: fees.get(s.id) ?? 0,
        changes: audit.get(s.id) ?? 0,
      };
      const score = healthScore(parts);
      return [s.id, { score, label: healthLabel(score, s.createdAt, now), parts }];
    })
  );
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Plan limits
// ---------------------------------------------------------------------------

/** How full a limit has to be before the school is flagged, in percent. */
export const NEAR_LIMIT_PCT = 90;

export type LimitUse = { kind: "students" | "staff" | "storage"; label: string; used: number; limit: number; pct: number };

/** The plan limits a school has used 90% or more of (most used first). Storage is compared in MB. */
export function limitsNearlyFull(school: SchoolSubscription, used: { students: number; staff: number; storageBytes: number }): LimitUse[] {
  const limits = schoolLimits(school);
  const rows: LimitUse[] = [];
  const add = (kind: LimitUse["kind"], label: string, value: number, limit: number | null) => {
    if (!limit) return;
    const pct = Math.round((value / limit) * 100);
    if (pct >= NEAR_LIMIT_PCT) rows.push({ kind, label, used: value, limit, pct });
  };
  add("students", "students", used.students, limits.students);
  add("staff", "staff", used.staff, limits.staff);
  add("storage", "storage", Math.round(used.storageBytes / 1024 / 1024), limits.storageMb);
  return rows.sort((a, b) => b.pct - a.pct);
}

/** Active student and staff counts per school, two grouped queries. */
export async function activeHeadcounts(schoolIds?: string[]) {
  const where = scope(schoolIds);
  const [students, staff] = await Promise.all([
    prisma.student.groupBy({ by: ["schoolId"], where: { ...where, status: "ACTIVE" }, _count: { _all: true } }),
    prisma.staff.groupBy({ by: ["schoolId"], where: { ...where, employmentStatus: "ACTIVE" }, _count: { _all: true } }),
  ]);
  return { students: toMap(students), staff: toMap(staff) };
}

/** Bytes of uploaded attachments per school. */
export async function storageUsedBytes(schoolIds?: string[]): Promise<Map<string, number>> {
  const rows = await prisma.attachment.groupBy({ by: ["schoolId"], where: scope(schoolIds), _sum: { fileSize: true } });
  return new Map(rows.map((r) => [r.schoolId, r._sum.fileSize ?? 0]));
}
