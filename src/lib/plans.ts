import type { SchoolPlan } from "@prisma/client";
import type { Permission } from "@/lib/rbac";

/**
 * Subscription plans a Super Admin assigns to each school. A plan decides
 * which modules the school can use; a user's role still decides what they can
 * do inside those modules. Each plan includes everything in the plans below it.
 * On top of the plan, a school can have single modules switched on or off
 * (`extraModules` / `disabledModules`), and a lapsed plan falls back to Basic.
 *
 * Client-safe (no server-only imports) so the shell can hide nav items too —
 * the authoritative check is `roleCan` in the guards, with the school's
 * modules read from the database on every request.
 */

export const SCHOOL_PLANS: SchoolPlan[] = ["BASIC", "STANDARD", "ADVANCED"];

const PLAN_RANK: Record<SchoolPlan, number> = { BASIC: 0, STANDARD: 1, ADVANCED: 2 };

export const PLAN_LABELS: Record<SchoolPlan, string> = {
  BASIC: "Basic",
  STANDARD: "Standard",
  ADVANCED: "Advanced",
};

export const PLAN_DESCRIPTIONS: Record<SchoolPlan, string> = {
  BASIC: "Day-to-day school running: people, attendance, timetable, homework, notices and fees.",
  STANDARD: "Adds academics and operations: exams, report cards, messaging, admissions, transport, library and reports.",
  ADVANCED: "Everything: payroll, labs, the AI assistant, School Insights, smart alerts and the audit log.",
};

/** Default caps per plan; null = unlimited. A school's own maxStudents/maxStaff/maxStorageMb override these. */
export const PLAN_LIMITS: Record<SchoolPlan, { students: number | null; staff: number | null; storageMb: number | null }> = {
  BASIC: { students: 500, staff: 50, storageMb: 2_048 },
  STANDARD: { students: 1500, staff: 150, storageMb: 10_240 },
  ADVANCED: { students: null, staff: null, storageMb: 51_200 },
};

type PlanModule = {
  /** Stable id stored in School.extraModules / disabledModules. */
  key: string;
  label: string;
  /** Lowest plan that includes the module. */
  plan: SchoolPlan;
  /** Permissions that only work when the school has the module. Empty = core, never gated. */
  permissions: Permission[];
};

/** Every module, grouped by the plan that unlocks it. Shown to the Super Admin and used for gating. */
export const PLAN_MODULES: PlanModule[] = [
  { key: "dashboard", label: "Dashboard", plan: "BASIC", permissions: [] },
  { key: "students", label: "Students & ID cards", plan: "BASIC", permissions: [] },
  { key: "staff", label: "Staff", plan: "BASIC", permissions: [] },
  { key: "setup", label: "School setup & classes", plan: "BASIC", permissions: [] },
  { key: "users", label: "User accounts", plan: "BASIC", permissions: [] },
  { key: "attendance", label: "Student & staff attendance", plan: "BASIC", permissions: [] },
  { key: "timetable", label: "Timetable", plan: "BASIC", permissions: [] },
  { key: "homework", label: "Homework", plan: "BASIC", permissions: [] },
  { key: "notices", label: "Notices", plan: "BASIC", permissions: [] },
  { key: "leave", label: "Leave", plan: "BASIC", permissions: [] },
  { key: "fees", label: "Fees", plan: "BASIC", permissions: [] },
  { key: "tasks", label: "Tasks & approvals", plan: "BASIC", permissions: [] },
  { key: "calendar", label: "School calendar", plan: "BASIC", permissions: [] },
  { key: "rollover", label: "Year-end promotion", plan: "BASIC", permissions: [] },

  { key: "exams", label: "Examinations & report cards", plan: "STANDARD", permissions: ["exams.view", "exams.manage", "exams.enterMarks", "questions.manage"] },
  { key: "academics", label: "Academic tracking", plan: "STANDARD", permissions: ["academics.view", "academics.manage", "academics.trackProgress"] },
  { key: "messages", label: "Parent–teacher messages", plan: "STANDARD", permissions: ["messages.view"] },
  { key: "admissions", label: "Admissions", plan: "STANDARD", permissions: ["admissions.view", "admissions.manage"] },
  { key: "certificates", label: "Certificates", plan: "STANDARD", permissions: ["certificates.manage"] },
  { key: "transport", label: "Transport", plan: "STANDARD", permissions: ["transport.view", "transport.manage", "transport.viewOwn", "transport.operateOwn", "tasks.assignDrivers"] },
  { key: "library", label: "Library", plan: "STANDARD", permissions: ["library.view", "library.manage", "library.viewOwn"] },
  { key: "reports", label: "Reports", plan: "STANDARD", permissions: ["reports.view"] },
  { key: "ptm", label: "Parent–teacher meetings", plan: "STANDARD", permissions: ["ptm.manage", "ptm.conduct", "ptm.book"] },
  { key: "conduct", label: "Conduct & wellbeing log", plan: "STANDARD", permissions: ["conduct.record", "conduct.manage", "conduct.viewOwn"] },
  { key: "teaching", label: "Lesson plans & observations", plan: "STANDARD", permissions: ["lessonPlans.write", "lessonPlans.review", "observations.manage", "observations.viewOwn"] },

  { key: "payroll", label: "Payroll", plan: "ADVANCED", permissions: ["payroll.manage", "payroll.payout", "payroll.viewOwn"] },
  { key: "labs", label: "Labs", plan: "ADVANCED", permissions: ["labs.view", "labs.manage", "labs.manageAssigned", "labs.book"] },
  { key: "ai", label: "AI assistant", plan: "ADVANCED", permissions: ["ai.use"] },
  { key: "insights", label: "School Insights", plan: "ADVANCED", permissions: ["dashboard.principal"] },
  { key: "alerts", label: "Smart alerts", plan: "ADVANCED", permissions: ["alerts.view", "alerts.manage"] },
  { key: "audit", label: "Audit log", plan: "ADVANCED", permissions: ["audit.view"] },
];

/** Modules that can be switched on/off per school (core modules are always on). */
export const GATED_MODULES = PLAN_MODULES.filter((m) => m.permissions.length > 0);
const GATED_KEYS = new Set(GATED_MODULES.map((m) => m.key));

const PERMISSION_MODULE = new Map<Permission, PlanModule>(
  PLAN_MODULES.flatMap((m) => m.permissions.map((p) => [p, m] as const))
);

export function planIncludes(plan: SchoolPlan, required: SchoolPlan): boolean {
  return PLAN_RANK[plan] >= PLAN_RANK[required];
}

/** Whether a school on `plan` (with no overrides) may use `permission`. No plan means no restriction. */
export function planAllows(plan: SchoolPlan | null | undefined, permission: Permission): boolean {
  if (!plan) return true;
  const mod = PERMISSION_MODULE.get(permission);
  return !mod || planIncludes(plan, mod.plan);
}

/**
 * Whether a school with these enabled gated modules may use `permission`.
 * `null` (a platform user with no school) means no restriction.
 */
export function modulesAllow(modules: readonly string[] | null | undefined, permission: Permission): boolean {
  if (!modules) return true;
  const mod = PERMISSION_MODULE.get(permission);
  return !mod || modules.includes(mod.key);
}

export function modulesForPlan(plan: SchoolPlan) {
  return PLAN_MODULES.filter((m) => planIncludes(plan, m.plan));
}

export type SchoolSubscription = {
  plan: SchoolPlan;
  planExpiresAt: Date | null;
  extraModules: string[];
  disabledModules: string[];
  maxStudents?: number | null;
  maxStaff?: number | null;
  maxStorageMb?: number | null;
};

export function isPlanLapsed(school: Pick<SchoolSubscription, "planExpiresAt">, now = new Date()): boolean {
  return !!school.planExpiresAt && school.planExpiresAt.getTime() <= now.getTime();
}

/** The plan in force today: a lapsed plan drops to Basic until it is renewed. */
export function effectivePlan(school: Pick<SchoolSubscription, "plan" | "planExpiresAt">, now = new Date()): SchoolPlan {
  return isPlanLapsed(school, now) ? "BASIC" : school.plan;
}

/** Keys of the gated modules this school can use today: its plan's, plus extras, minus disabled ones. */
export function effectiveModules(school: SchoolSubscription, now = new Date()): string[] {
  const plan = effectivePlan(school, now);
  const lapsed = isPlanLapsed(school, now);
  const keys = new Set(GATED_MODULES.filter((m) => planIncludes(plan, m.plan)).map((m) => m.key));
  // Extras are paid add-ons of the subscription, so they lapse with it.
  if (!lapsed) for (const key of school.extraModules) if (GATED_KEYS.has(key)) keys.add(key);
  for (const key of school.disabledModules) keys.delete(key);
  return GATED_MODULES.filter((m) => keys.has(m.key)).map((m) => m.key);
}

/** Student and staff caps in force today; null = unlimited. */
export function schoolLimits(school: SchoolSubscription, now = new Date()) {
  const defaults = PLAN_LIMITS[effectivePlan(school, now)];
  return {
    students: school.maxStudents ?? defaults.students,
    staff: school.maxStaff ?? defaults.staff,
    storageMb: school.maxStorageMb ?? defaults.storageMb,
  };
}

/** Days until the plan lapses (negative once lapsed); null when it never expires. */
export function daysUntilPlanExpiry(school: Pick<SchoolSubscription, "planExpiresAt">, now = new Date()): number | null {
  if (!school.planExpiresAt) return null;
  return Math.ceil((school.planExpiresAt.getTime() - now.getTime()) / 86_400_000);
}
