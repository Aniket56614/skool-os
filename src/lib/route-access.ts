import type { UserRole } from "@prisma/client";
import { roleCan, type Permission } from "@/lib/rbac";

/** Pages reachable without signing in. */
export const PUBLIC_PATHS = ["/login", "/forgot-password", "/reset-password", "/auth/signout", "/auth/support-return", "/verify", "/request-trial", "/terms", "/privacy", "/sitemap"];

export function isPublicPath(pathname: string) {
  // "/" is the public landing page; signed-in users are sent on to the dashboard.
  if (pathname === "/") return true;
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

type RouteRule = {
  /** Matches the path itself and anything below it; `*` matches one segment. */
  pattern: string;
  /** The role needs at least one of these. */
  anyOf: Permission[];
};

/**
 * Role guard for app pages, enforced by the proxy before a page renders.
 * Mirrors each page's own `requirePermission` call — the page check remains
 * the authoritative one (it reads the role from the database); this is the
 * first line of defence and keeps forbidden URLs from rendering at all.
 *
 * Most specific first: the first matching rule wins. Signed-in pages not
 * listed here (dashboard, account, notifications) only need a session.
 */
const ROUTE_RULES: RouteRule[] = [
  { pattern: "/question-bank", anyOf: ["questions.manage"] },
  { pattern: "/pickup", anyOf: ["pickup.manage", "pickup.view", "pickup.request"] },
  { pattern: "/platform/billing", anyOf: ["platform.billing"] },
  { pattern: "/platform/team", anyOf: ["platform.team"] },
  { pattern: "/platform/announcements", anyOf: ["platform.announce"] },
  { pattern: "/platform/audit", anyOf: ["platform.audit"] },
  { pattern: "/platform/tickets", anyOf: ["platform.support"] },
  { pattern: "/platform/assistant", anyOf: ["platform.ai"] },
  { pattern: "/platform/security", anyOf: ["platform.support"] },
  { pattern: "/platform/people", anyOf: ["platform.support"] },
  { pattern: "/platform/requests", anyOf: ["platform.editSchools"] },
  { pattern: "/platform/approvals", anyOf: ["platform.editSchools"] },
  { pattern: "/platform", anyOf: ["platform.manageSchools"] },
  { pattern: "/help", anyOf: ["support.tickets"] },
  { pattern: "/insights", anyOf: ["dashboard.principal"] },

  { pattern: "/students/new", anyOf: ["students.manage"] },
  { pattern: "/students/import", anyOf: ["students.import"] },
  { pattern: "/students/id-cards", anyOf: ["students.manage"] },
  { pattern: "/students", anyOf: ["students.view"] },

  { pattern: "/staff/new", anyOf: ["staff.manage"] },
  { pattern: "/staff/import", anyOf: ["staff.manage"] },
  { pattern: "/staff", anyOf: ["staff.view"] },

  { pattern: "/attendance/students/import", anyOf: ["attendance.student.mark"] },
  { pattern: "/attendance/students", anyOf: ["attendance.student.view"] },
  { pattern: "/attendance/staff/import", anyOf: ["attendance.staff.mark"] },
  { pattern: "/attendance/staff", anyOf: ["attendance.staff.view"] },

  { pattern: "/exams/new", anyOf: ["exams.manage"] },
  { pattern: "/exams/*/marks", anyOf: ["exams.enterMarks"] },
  { pattern: "/exams/*/edit", anyOf: ["exams.manage"] },
  { pattern: "/exams/*/print", anyOf: ["exams.enterMarks"] },
  { pattern: "/exams/*/report-cards", anyOf: ["exams.enterMarks"] },
  { pattern: "/exams/settings", anyOf: ["exams.manage"] },
  { pattern: "/exams/final", anyOf: ["exams.manage", "exams.enterMarks"] },
  { pattern: "/exams", anyOf: ["exams.view"] },

  { pattern: "/fees/setup", anyOf: ["fees.manage"] },
  { pattern: "/fees", anyOf: ["fees.view"] },

  { pattern: "/homework/new", anyOf: ["homework.manage"] },
  { pattern: "/homework/*/edit", anyOf: ["homework.manage"] },
  { pattern: "/homework", anyOf: ["homework.view"] },

  { pattern: "/leave/approvals", anyOf: ["leave.approve", "leave.approveStudent"] },
  { pattern: "/leave/settings", anyOf: ["leave.manage"] },
  { pattern: "/leave", anyOf: ["leave.apply", "leave.applyStudent"] },

  { pattern: "/notices/new", anyOf: ["notices.manage"] },
  { pattern: "/notices/*/edit", anyOf: ["notices.manage"] },
  { pattern: "/notices", anyOf: ["notices.view"] },

  { pattern: "/transport/vehicles", anyOf: ["transport.view"] },
  { pattern: "/transport/drivers", anyOf: ["transport.view"] },
  { pattern: "/transport/routes", anyOf: ["transport.view"] },
  { pattern: "/transport/today", anyOf: ["transport.view"] },
  { pattern: "/transport/import", anyOf: ["transport.manage"] },
  // Drivers (transport.viewOwn) get their own route, trips, students, vehicle and history pages.
  { pattern: "/transport/trips", anyOf: ["transport.viewOwn"] },
  { pattern: "/transport/students", anyOf: ["transport.viewOwn"] },
  { pattern: "/transport/vehicle", anyOf: ["transport.viewOwn"] },
  { pattern: "/transport/history", anyOf: ["transport.viewOwn"] },
  { pattern: "/transport", anyOf: ["transport.view", "transport.viewOwn"] },

  { pattern: "/library/import", anyOf: ["library.manage"] },
  { pattern: "/library/books", anyOf: ["library.view"] },
  { pattern: "/library/sections", anyOf: ["library.view"] },
  // Students, parents and teachers (library.viewOwn) only get the overview page, which shows their own loans.
  { pattern: "/library", anyOf: ["library.view", "library.viewOwn"] },

  // The lab sheet is leadership-only; in-charges can import equipment for their own labs.
  { pattern: "/labs/import", anyOf: ["labs.manage", "labs.manageAssigned"] },
  { pattern: "/labs", anyOf: ["labs.view"] },

  { pattern: "/admissions", anyOf: ["admissions.view"] },
  { pattern: "/certificates", anyOf: ["certificates.manage"] },
  { pattern: "/payroll/salaries", anyOf: ["payroll.manage"] },
  { pattern: "/payroll/payouts", anyOf: ["payroll.payout"] },
  { pattern: "/payroll/runs", anyOf: ["payroll.manage"] },
  // Staff (payroll.viewOwn) get the overview page with their own pay slips, and can open those slips.
  { pattern: "/payroll", anyOf: ["payroll.manage", "payroll.viewOwn"] },

  { pattern: "/academics", anyOf: ["academics.view"] },
  { pattern: "/alerts", anyOf: ["alerts.view"] },
  { pattern: "/assistant", anyOf: ["ai.use"] },
  { pattern: "/messages", anyOf: ["messages.view"] },
  { pattern: "/reports", anyOf: ["reports.view"] },
  { pattern: "/school-setup", anyOf: ["school.viewSetup"] },
  { pattern: "/tasks", anyOf: ["tasks.viewOwn"] },
  { pattern: "/timetable", anyOf: ["timetable.view"] },
  { pattern: "/users", anyOf: ["users.manage"] },
  { pattern: "/audit-log", anyOf: ["audit.view"] },
];

function matches(pattern: string, pathname: string) {
  const want = pattern.split("/").filter(Boolean);
  const have = pathname.split("/").filter(Boolean);
  if (have.length < want.length) return false;
  return want.every((segment, i) => segment === "*" || segment === have[i]);
}

/** Whether `role` may open `pathname`. Unlisted paths only require a session. */
export function canAccessRoute(role: UserRole, pathname: string): boolean {
  const rule = ROUTE_RULES.find((r) => matches(r.pattern, pathname));
  if (!rule) return true;
  return rule.anyOf.some((permission) => roleCan(role, permission));
}
