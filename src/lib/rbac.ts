import type { PlatformRole, UserRole } from "@prisma/client";
import { modulesAllow } from "@/lib/plans";

/**
 * Every permission recognized by the platform. Keeping this as a flat string
 * union (rather than free-form strings) means a typo in a `can()` check is a
 * compile error, not a silent authorization bypass.
 */
export type Permission =
  | "questions.manage"
  | "pickup.manage"
  | "pickup.view"
  | "pickup.request"
  | "school.manage" // edit school profile, academic structure
  | "school.viewSetup"
  | "users.manage" // create/deactivate logins, assign roles
  | "audit.view" // see who created, changed or deleted what
  | "students.view"
  | "students.manage" // create/edit/archive
  | "students.import"
  | "staff.view"
  | "staff.manage"
  | "attendance.student.mark"
  | "attendance.student.view"
  | "attendance.staff.mark"
  | "attendance.staff.view"
  | "tasks.view"
  | "tasks.manage" // create/assign/approve tasks for others
  | "tasks.viewOwn"
  | "tasks.assignDrivers" // give tasks to driver logins only (transport desk); no school-wide task access
  | "dashboard.principal"
  | "dashboard.admin"
  | "dashboard.teacher"
  | "platform.manageSchools" // super admin only: open the platform pages and see schools
  | "platform.editSchools" // create, edit, activate, delete, export and template schools
  | "platform.plans" // plans, modules, limits
  | "platform.billing" // prices, invoices, revenue
  | "platform.support" // support login, school admin logins, tickets
  | "platform.announce" // platform announcements
  | "platform.team" // invite and manage Super Admins
  | "platform.audit" // platform audit log
  | "platform.ai" // platform AI assistant: answers from platform-level data only, within the Super Admin's other platform.* permissions
  | "support.tickets" // a school raising support tickets and deciding support access
  | "leave.apply"
  | "leave.approve"
  | "leave.manage" // configure leave types & balances
  | "leave.applyStudent" // a parent requesting leave for their own child
  | "leave.approveStudent" // review student leave (teachers: only their own class)
  | "timetable.manage"
  | "timetable.view"
  | "homework.manage"
  | "homework.view"
  | "homework.submit"
  | "notices.manage"
  | "notices.view"
  | "fees.view" // see fee structures/ledgers (parents see only their own children)
  | "fees.manage" // configure categories, structures, concessions, late fee rules
  | "fees.collect" // record payments, issue receipts, process refunds
  | "exams.view" // see exams/schedules/results (parents see only their own children)
  | "exams.manage" // create exams, schedules, max/passing marks
  | "exams.enterMarks" // enter marks: teachers for subjects they teach, exam managers for any
  | "academics.view" // see syllabus progress
  | "academics.manage" // create/edit syllabus units & topics
  | "academics.trackProgress" // mark syllabus topics complete/incomplete
  | "messages.view" // parent-teacher communication inbox
  | "alerts.view" // see automated alerts
  | "alerts.manage" // resolve alerts, tune thresholds, run scans
  | "reports.view" // open the Reports module (each report also needs its own data permission)
  | "ai.use" // chat with the AI assistant (it only ever exposes tools the role's own permissions allow)
  | "transport.view" // see vehicles, drivers, routes, stops and student assignments
  | "transport.manage" // create/edit/delete transport records and assign drivers/students
  | "transport.viewOwn" // a driver viewing only their own assigned route
  | "transport.operateOwn" // a driver records their own trip, student boarding and vehicle checks
  | "library.view" // see the catalogue and every loan
  | "library.manage" // add/edit books, issue and return, fines, library settings
  | "library.viewOwn" // see only your own loans (parents: their children's)
  | "labs.view" // see labs, equipment and the booking schedule
  | "labs.manage" // create/edit labs, assign in-charges, manage every lab
  | "labs.manageAssigned" // manage equipment and bookings only of labs you are in charge of
  | "labs.book" // book a lab session
  | "admissions.view" // see the enquiry pipeline
  | "admissions.manage" // record enquiries, follow-ups and stage changes (admitting also needs students.manage)
  | "certificates.manage" // issue, print and cancel transfer, bonafide and character certificates
  | "payroll.manage" // salary structures, monthly payroll runs and every pay slip
  | "payroll.payout" // send salaries online (RazorpayX) and connect the school's payout account: School Admin, Principal, Vice Principal only
  | "payroll.viewOwn" // a staff member viewing their own finalized pay slips (payroll.manage roles see every slip instead)
  | "approvals.view" // one inbox of every decision waiting on you (each item still needs its own module permission)
  | "calendar.view" // the school calendar: events, holidays, exams, PTMs (filtered to what the viewer is invited to)
  | "calendar.manage" // add, edit and remove calendar events
  | "promotions.manage" // year-end rollover: promote, detain or graduate students into the next academic year
  | "ptm.manage" // schedule parent-teacher meetings and see every booking
  | "ptm.conduct" // a class teacher meeting families: their own bookings, attendance and notes
  | "ptm.book" // a parent booking a meeting slot for their child
  | "conduct.record" // log a concern or merit for a student (teachers: only students they teach)
  | "conduct.manage" // see the whole school's conduct log, confidential notes included, and close records
  | "conduct.viewOwn" // parents: entries the school chose to share about their own children
  | "lessonPlans.write" // a teacher writing weekly lesson plans for the classes they teach
  | "lessonPlans.review" // approve lesson plans or send them back for changes
  | "observations.manage" // record classroom observations of any teacher
  | "observations.viewOwn" // a teacher reading observations shared with them
  | "requests.raise"; // a parent asking the office for a certificate or fee concession

const ALL_STAFF_ADMIN: Permission[] = [
  "questions.manage",
  "pickup.manage",
  "school.manage",
  "school.viewSetup",
  "users.manage",
  "audit.view",
  "students.view",
  "students.manage",
  "students.import",
  "staff.view",
  "staff.manage",
  "attendance.student.mark",
  "attendance.student.view",
  "attendance.staff.mark",
  "attendance.staff.view",
  "tasks.view",
  "tasks.manage",
  "tasks.viewOwn",
  "dashboard.principal",
  "dashboard.admin",
  "leave.apply",
  "leave.approve",
  "leave.manage",
  "leave.approveStudent",
  "timetable.manage",
  "timetable.view",
  "homework.manage",
  "homework.view",
  "notices.manage",
  "notices.view",
  "fees.view",
  "fees.manage",
  "fees.collect",
  "exams.view",
  "exams.manage",
  "exams.enterMarks",
  "academics.view",
  "academics.manage",
  "alerts.view",
  "alerts.manage",
  "reports.view",
  "ai.use",
  "transport.view",
  "transport.manage",
  "library.view",
  "library.manage",
  "labs.view",
  "labs.manage",
  "labs.book",
  "admissions.view",
  "admissions.manage",
  "certificates.manage",
  "payroll.manage",
  "payroll.payout",
  "support.tickets",
  "approvals.view",
  "calendar.view",
  "calendar.manage",
  "promotions.manage",
  "ptm.manage",
  "conduct.record",
  "conduct.manage",
  "lessonPlans.review",
  "observations.manage",
];

const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  SUPER_ADMIN: [
    "platform.manageSchools",
    "platform.editSchools",
    "platform.plans",
    "platform.billing",
    "platform.support",
    "platform.announce",
    "platform.team",
    "platform.audit",
    "platform.ai",
  ],
  SCHOOL_ADMIN: ALL_STAFF_ADMIN,
  PRINCIPAL: ALL_STAFF_ADMIN,
  VICE_PRINCIPAL: ALL_STAFF_ADMIN,
  ACADEMIC_COORDINATOR: [
    "questions.manage",
    "school.viewSetup",
    "students.view",
    "students.manage",
    "staff.view",
    "attendance.student.view",
    "attendance.staff.view",
    "tasks.view",
    "tasks.manage",
    "tasks.viewOwn",
    "dashboard.admin",
    "leave.apply",
    "leave.approve",
    "leave.approveStudent",
    "timetable.manage",
    "timetable.view",
    "homework.manage",
    "homework.view",
    "notices.view",
    "exams.view",
    "exams.manage",
    "exams.enterMarks",
    "academics.view",
    "academics.manage",
    "alerts.view",
    "reports.view",
    "ai.use",
    "library.view",
    "labs.view",
    "labs.book",
    "admissions.view",
    "admissions.manage",
    "certificates.manage",
    "payroll.viewOwn",
    "approvals.view",
    "calendar.view",
    "calendar.manage",
    "ptm.manage",
    "conduct.record",
    "conduct.manage",
    "lessonPlans.review",
    "observations.manage",
  ],
  HR_ADMIN: [
    "pickup.manage",
    "school.viewSetup",
    "staff.view",
    "staff.manage",
    "attendance.staff.mark",
    "attendance.staff.view",
    "tasks.view",
    "tasks.manage",
    "tasks.viewOwn",
    "dashboard.admin",
    "leave.apply",
    "leave.approve",
    "leave.manage",
    "timetable.view",
    "homework.view",
    "notices.view",
    "reports.view",
    "ai.use",
    "payroll.manage",
    "approvals.view",
    "calendar.view",
  ],
  ACCOUNTANT: [
    "school.viewSetup",
    "students.view",
    "staff.view",
    "tasks.viewOwn",
    "dashboard.admin",
    "leave.apply",
    "notices.view",
    "fees.view",
    "fees.manage",
    "fees.collect",
    "reports.view",
    "ai.use",
    "admissions.view",
    "payroll.manage",
    "approvals.view",
    "calendar.view",
  ],
  TEACHER: [
    "questions.manage",
    "students.view",
    "attendance.student.mark",
    "attendance.student.view",
    "tasks.viewOwn",
    "dashboard.teacher",
    "leave.apply",
    "leave.approveStudent",
    "timetable.view",
    "homework.manage",
    "homework.view",
    "notices.view",
    "exams.view",
    "exams.enterMarks",
    "academics.view",
    "academics.trackProgress",
    "messages.view",
    "ai.use",
    "library.viewOwn",
    "labs.view",
    "labs.book",
    "labs.manageAssigned",
    "payroll.viewOwn",
    "calendar.view",
    "ptm.conduct",
    "conduct.record",
    "lessonPlans.write",
    "observations.viewOwn",
  ],
  TRANSPORT_MANAGER: [
    "school.viewSetup",
    "students.view",
    "tasks.viewOwn",
    "leave.apply",
    "notices.view",
    "transport.view",
    "transport.manage",
    "tasks.assignDrivers",
    "payroll.viewOwn",
    "calendar.view",
  ],
  DRIVER: ["tasks.viewOwn", "leave.apply", "notices.view", "transport.viewOwn", "transport.operateOwn", "payroll.viewOwn", "calendar.view"],
  // Library only: the librarian can't open any other module's data.
  // Reports and the assistant only ever show data a role's other permissions allow, so here: library data only.
  LIBRARIAN: ["students.view", "tasks.viewOwn", "leave.apply", "notices.view", "library.view", "library.manage", "reports.view", "ai.use", "payroll.viewOwn", "calendar.view"],
  // Labs only, and only the labs they are made in-charge of can be changed.
  LAB_ASSISTANT: ["tasks.viewOwn", "leave.apply", "notices.view", "labs.view", "labs.book", "labs.manageAssigned", "reports.view", "ai.use", "payroll.viewOwn", "calendar.view"],
  PARENT: ["pickup.request", "leave.applyStudent", "homework.view", "notices.view", "fees.view", "exams.view", "academics.view", "messages.view", "ai.use", "library.viewOwn", "calendar.view", "ptm.book", "conduct.viewOwn", "requests.raise"],
  STUDENT: ["pickup.view", "homework.view", "homework.submit", "notices.view", "timetable.view", "fees.view", "exams.view", "ai.use", "library.viewOwn", "calendar.view"],
};

export function permissionsForRole(role: UserRole): Permission[] {
  return ROLE_PERMISSIONS[role] ?? [];
}

/**
 * Who is asking: a bare role, or a signed-in user whose school's plan also
 * limits which modules they can use (`modules`: the school's enabled module
 * keys, null = unrestricted). Pass the session (not `session.role`) wherever
 * one is available so the plan is respected.
 */
export type Access =
  | UserRole
  | {
      role: UserRole;
      modules?: readonly string[] | null;
      /** Super Admins: limits which platform.* permissions apply (null = Owner). */
      platformRole?: PlatformRole | null;
    };

/** Which platform.* permissions each kind of Super Admin has. */
export const PLATFORM_ROLE_PERMISSIONS: Record<PlatformRole, Permission[]> = {
  OWNER: [
    "platform.manageSchools",
    "platform.editSchools",
    "platform.plans",
    "platform.billing",
    "platform.support",
    "platform.announce",
    "platform.team",
    "platform.audit",
    "platform.ai",
  ],
  SUPPORT: ["platform.manageSchools", "platform.support", "platform.announce", "platform.audit", "platform.ai"],
  BILLING: ["platform.manageSchools", "platform.plans", "platform.billing", "platform.audit", "platform.ai"],
};

export const PLATFORM_ROLE_LABELS: Record<PlatformRole, string> = {
  OWNER: "Owner",
  SUPPORT: "Support",
  BILLING: "Billing",
};

function platformAllows(access: Exclude<Access, UserRole>, permission: Permission): boolean {
  if (!permission.startsWith("platform.")) return true;
  return PLATFORM_ROLE_PERMISSIONS[access.platformRole ?? "OWNER"].includes(permission);
}

export function accessRole(access: Access): UserRole {
  return typeof access === "string" ? access : access.role;
}

/** The role grants `permission` but the school's plan doesn't include its module. */
export function blockedByPlan(access: Access, permission: Permission): boolean {
  if (typeof access === "string") return false;
  return permissionsForRole(access.role).includes(permission) && !modulesAllow(access.modules, permission);
}

export function roleCan(access: Access, permission: Permission): boolean {
  if (!permissionsForRole(accessRole(access)).includes(permission)) return false;
  return typeof access === "string" || (modulesAllow(access.modules, permission) && platformAllows(access, permission));
}

/** Human-friendly labels for role select inputs and badges across the UI. */
export const ROLE_LABELS: Record<UserRole, string> = {
  SUPER_ADMIN: "Super Admin",
  SCHOOL_ADMIN: "School Admin",
  PRINCIPAL: "Principal",
  VICE_PRINCIPAL: "Vice Principal",
  ACADEMIC_COORDINATOR: "Academic Coordinator",
  HR_ADMIN: "HR / Admin Staff",
  ACCOUNTANT: "Accountant",
  TEACHER: "Teacher",
  PARENT: "Parent",
  STUDENT: "Student",
  TRANSPORT_MANAGER: "Transport Manager",
  DRIVER: "Driver",
  LIBRARIAN: "Librarian",
  LAB_ASSISTANT: "Lab Assistant",
};

/** Roles that hold a Staff employee profile (as opposed to Parent/Student). */
export const STAFF_ROLES: UserRole[] = [
  "SCHOOL_ADMIN",
  "PRINCIPAL",
  "VICE_PRINCIPAL",
  "ACADEMIC_COORDINATOR",
  "HR_ADMIN",
  "ACCOUNTANT",
  "TEACHER",
  "TRANSPORT_MANAGER",
  "DRIVER",
  "LIBRARIAN",
  "LAB_ASSISTANT",
];

/** Which dashboard shell a role should land on after login. */
export function dashboardForRole(role: UserRole): "admin" | "teacher" | "platform" | "parent" | "student" | "driver" | "restricted" {
  if (role === "SUPER_ADMIN") return "platform";
  if (role === "TEACHER") return "teacher";
  if (role === "PARENT") return "parent";
  if (role === "STUDENT") return "student";
  if (role === "DRIVER") return "driver";
  if (
    role === "SCHOOL_ADMIN" ||
    role === "PRINCIPAL" ||
    role === "VICE_PRINCIPAL" ||
    role === "ACADEMIC_COORDINATOR" ||
    role === "HR_ADMIN" ||
    role === "ACCOUNTANT" ||
    role === "TRANSPORT_MANAGER" ||
    role === "LIBRARIAN" ||
    role === "LAB_ASSISTANT"
  ) {
    return "admin";
  }
  return "restricted";
}
