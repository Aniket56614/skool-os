import type { Permission } from "@/lib/rbac";
import type { UserRole } from "@prisma/client";
import {
  LayoutDashboard,
  LifeBuoy,
  CreditCard,
  ShieldUser,
  Activity,
  Crown,
  Users,
  GraduationCap,
  Building2,
  CalendarCheck,
  ClipboardList,
  UserCog,
  Settings,
  School,
  CalendarClock,
  CalendarRange,
  BookOpen,
  Megaphone,
  Wallet,
  FileText,
  TrendingUp,
  MessageSquare,
  Gauge,
  BellRing,
  BarChart3,
  Sparkles,
  Bus,
  UserCheck,
  Layers,
  History,
  Library,
  FlaskConical,
  UserPlus,
  ScrollText,
  Banknote,
  IdCard,
  Inbox,
  LineChart,
  ShieldCheck,
  UserSearch,
  CalendarDays,
  Handshake,
  ShieldAlert,
  NotebookPen,
  Eye,
  ArrowUpFromLine,
  Repeat,
  Stamp,
  FileQuestion,
  Plug,
  type LucideIcon,
} from "lucide-react";

export const NAV_GROUPS = [
  "Overview",
  // Super Admin only: the platform console, by job.
  "Schools",
  "Revenue",
  "Support",
  "System",
  "Academics",
  "Operations",
  "Communication",
  "Management",
  "Administration",
] as const;

export type NavGroup = (typeof NAV_GROUPS)[number];

/** Live counters the shell can attach to a nav item (computed in the app layout). */
export type NavBadgeKey = "alerts" | "tasks" | "leaveApprovals" | "messages" | "support" | "trials" | "approvals" | "platformApprovals";

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  permission?: Permission;
  group: NavGroup;
  /** Two-key "go to" chord shown in tooltips and the command palette, e.g. ["G", "S"]. */
  shortcut?: [string, string];
  badge?: NavBadgeKey;
  /** Extra words the command palette should match on. */
  keywords?: string;
  /** False keeps the item in the command palette and breadcrumbs but out of the sidebar (it lives elsewhere already). */
  sidebar?: false;
};

export const NAV_ITEMS: NavItem[] = [
  { label: "Question Bank", href: "/question-bank", icon: FileQuestion, permission: "questions.manage", group: "Academics", keywords: "questions papers answer key print" },
  { label: "Student Pickup", href: "/pickup", icon: ShieldCheck, permission: "pickup.manage", group: "Operations", keywords: "gate guardian departure handover pass" },
  { label: "Student Pickup", href: "/pickup", icon: ShieldCheck, permission: "pickup.view", group: "Operations", keywords: "child collector authorisation pass" },
  { label: "Message Languages", href: "/communication/languages", icon: MessageSquare, permission: "notices.view", group: "Communication", keywords: "hindi marathi translation language preference" },
  { label: "Schools", href: "/platform/schools", icon: School, permission: "platform.manageSchools", group: "Schools", keywords: "plans subscriptions tenants tags bulk" },
  { label: "Trial Requests", href: "/platform/requests", icon: Inbox, permission: "platform.editSchools", group: "Schools", badge: "trials", keywords: "signup leads new schools free trial" },
  { label: "Find a Person", href: "/platform/people", icon: UserSearch, permission: "platform.support", group: "Schools", keywords: "search parent student staff phone email which school" },

  { label: "Billing", href: "/platform/billing", icon: CreditCard, permission: "platform.billing", group: "Revenue", keywords: "invoices revenue mrr prices gst" },
  { label: "Platform Insights", href: "/platform/insights", icon: LineChart, permission: "platform.manageSchools", group: "Revenue", keywords: "trends revenue growth churn conversion adoption" },

  { label: "Support Tickets", href: "/platform/tickets", icon: LifeBuoy, permission: "platform.support", group: "Support", badge: "support", keywords: "help requests issues" },
  { label: "Announcements", href: "/platform/announcements", icon: Megaphone, permission: "platform.announce", group: "Support", keywords: "broadcast message all schools banner" },

  { label: "Platform Status", href: "/platform/status", icon: Activity, permission: "platform.manageSchools", group: "System", keywords: "health cron emails errors database maintenance" },
  { label: "Security", href: "/platform/security", icon: ShieldCheck, permission: "platform.support", group: "System", keywords: "sign in login failed locked unlock sessions" },
  { label: "Super Admins", href: "/platform/team", icon: ShieldUser, permission: "platform.team", group: "System", keywords: "team owners roles invite" },
  { label: "Approvals", href: "/platform/approvals", icon: ShieldCheck, permission: "platform.editSchools", group: "System", badge: "platformApprovals", keywords: "second owner approve reject delete bulk" },
  { label: "Platform Audit", href: "/platform/audit", icon: History, permission: "platform.audit", group: "System", keywords: "changes history super admin" },

  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard, group: "Overview", shortcut: ["G", "D"], keywords: "home overview" },
  { label: "AI Assistant", href: "/platform/assistant", icon: Sparkles, permission: "platform.ai", group: "Overview", keywords: "ai ask chat questions summary platform" },
  {
    label: "School Insights",
    href: "/insights",
    icon: Gauge,
    permission: "dashboard.principal",
    group: "Overview",
    shortcut: ["G", "X"],
    keywords: "executive principal kpi leadership trends analytics",
  },
  { label: "Approvals", href: "/approvals", icon: Stamp, permission: "approvals.view", group: "Overview", badge: "approvals", shortcut: ["G", "P"], keywords: "inbox decisions approve reject pending leave refund concession certificate admission lesson plan" },
  { label: "Calendar", href: "/calendar", icon: CalendarDays, permission: "calendar.view", group: "Overview", shortcut: ["G", "C"], keywords: "events holidays schedule dates term planner" },

  { label: "Students", href: "/students", icon: GraduationCap, permission: "students.view", group: "Academics", shortcut: ["G", "S"], keywords: "pupils admission" },
  { label: "Admissions", href: "/admissions", icon: UserPlus, permission: "admissions.view", group: "Academics", keywords: "enquiry enquiries applications new admission leads" },
  { label: "Student ID Cards", href: "/students/id-cards", icon: IdCard, permission: "students.manage", group: "Academics", keywords: "identity card print badge qr", sidebar: false },
  { label: "Staff", href: "/staff", icon: Users, permission: "staff.view", group: "Academics", shortcut: ["G", "T"], keywords: "teachers employees" },
  { label: "Classes", href: "/school-setup?tab=classes", icon: Layers, permission: "school.viewSetup", group: "Academics", keywords: "sections grades", sidebar: false },
  { label: "Timetable", href: "/timetable", icon: CalendarClock, permission: "timetable.view", group: "Academics", keywords: "schedule periods" },
  { label: "Substitutions", href: "/timetable/substitutions", icon: Repeat, permission: "timetable.manage", group: "Academics", keywords: "cover absent teacher arrangement proxy free period" },
  { label: "Homework", href: "/homework", icon: BookOpen, permission: "homework.view", group: "Academics", shortcut: ["G", "H"], keywords: "assignments" },
  { label: "Examinations", href: "/exams", icon: FileText, permission: "exams.view", group: "Academics", shortcut: ["G", "E"], keywords: "exams marks results report card" },
  { label: "Academic Tracking", href: "/academics", icon: TrendingUp, permission: "academics.view", group: "Academics", keywords: "syllabus progress" },
  { label: "Lesson Plans", href: "/lesson-plans", icon: NotebookPen, permission: "lessonPlans.write", group: "Academics", keywords: "weekly plan teaching planner" },
  { label: "Lesson Plans", href: "/lesson-plans", icon: NotebookPen, permission: "lessonPlans.review", group: "Academics", keywords: "weekly plan review approve teaching" },
  { label: "Observations", href: "/observations", icon: Eye, permission: "observations.manage", group: "Academics", keywords: "classroom observation appraisal teacher feedback walk-through" },
  { label: "My Observations", href: "/observations", icon: Eye, permission: "observations.viewOwn", group: "Academics", keywords: "classroom observation feedback" },
  { label: "Conduct", href: "/conduct", icon: ShieldAlert, permission: "conduct.record", group: "Academics", keywords: "discipline behaviour incident merit counselling wellbeing" },
  { label: "Conduct", href: "/conduct", icon: ShieldAlert, permission: "conduct.viewOwn", group: "Academics", keywords: "behaviour merit school notes" },

  {
    label: "Student Attendance",
    href: "/attendance/students",
    icon: CalendarCheck,
    permission: "attendance.student.view",
    group: "Operations",
    shortcut: ["G", "A"],
    keywords: "present absent mark",
  },
  {
    label: "Staff Attendance",
    href: "/attendance/staff",
    icon: UserCheck,
    permission: "attendance.staff.view",
    group: "Operations",
    keywords: "present absent",
  },
  { label: "Leave", href: "/leave", icon: CalendarRange, permission: "leave.apply", group: "Operations", badge: "leaveApprovals", keywords: "holiday time off" },
  { label: "Leave", href: "/leave", icon: CalendarRange, permission: "leave.applyStudent", group: "Operations", keywords: "absence time off" },
  { label: "Fees", href: "/fees", icon: Wallet, permission: "fees.view", group: "Operations", shortcut: ["G", "F"], keywords: "payments collection dues" },
  { label: "Transport", href: "/transport", icon: Bus, permission: "transport.view", group: "Operations", keywords: "bus routes vehicles drivers" },
  { label: "My Route", href: "/transport", icon: Bus, permission: "transport.viewOwn", group: "Operations", keywords: "bus route" },
  { label: "My Students", href: "/transport/students", icon: Users, permission: "transport.viewOwn", group: "Operations", keywords: "assigned pupils pickup drop" },
  { label: "Trips", href: "/transport/trips", icon: ClipboardList, permission: "transport.viewOwn", group: "Operations", keywords: "start trip pickup drop attendance" },
  { label: "My Vehicle", href: "/transport/vehicle", icon: Bus, permission: "transport.viewOwn", group: "Operations", keywords: "vehicle inspection documents insurance fitness" },
  { label: "Trip History", href: "/transport/history", icon: History, permission: "transport.viewOwn", group: "Operations", keywords: "completed previous journeys" },
  { label: "Library", href: "/library", icon: Library, permission: "library.view", group: "Operations", keywords: "books issue return loans catalogue" },
  { label: "Library", href: "/library", icon: Library, permission: "library.viewOwn", group: "Operations", keywords: "books borrowed due" },
  { label: "Payroll", href: "/payroll", icon: Banknote, permission: "payroll.manage", group: "Operations", keywords: "salary salaries pay slip payslip wages" },
  { label: "My Pay Slips", href: "/payroll", icon: Banknote, permission: "payroll.viewOwn", group: "Operations", keywords: "salary payslip" },
  { label: "Labs", href: "/labs", icon: FlaskConical, permission: "labs.view", group: "Operations", keywords: "computer physics chemistry biology lab equipment booking" },

  { label: "Messages", href: "/messages", icon: MessageSquare, permission: "messages.view", group: "Communication", badge: "messages", keywords: "chat parents" },
  { label: "Notices", href: "/notices", icon: Megaphone, permission: "notices.view", group: "Communication", keywords: "announcements circular" },
  { label: "Parent–Teacher Meetings", href: "/ptm", icon: Handshake, permission: "ptm.manage", group: "Communication", keywords: "ptm meeting parents slots booking" },
  { label: "Parent–Teacher Meetings", href: "/ptm", icon: Handshake, permission: "ptm.conduct", group: "Communication", keywords: "ptm meeting parents slots" },
  { label: "Parent–Teacher Meetings", href: "/ptm", icon: Handshake, permission: "ptm.book", group: "Communication", keywords: "ptm meeting teacher book slot" },
  { label: "Requests", href: "/requests", icon: FileQuestion, permission: "requests.raise", group: "Communication", keywords: "certificate bonafide transfer concession apply office" },
  { label: "Tasks & Approvals", href: "/tasks", icon: ClipboardList, permission: "tasks.viewOwn", group: "Communication", badge: "tasks", keywords: "todo approvals" },

  { label: "Reports", href: "/reports", icon: BarChart3, permission: "reports.view", group: "Management", shortcut: ["G", "R"], keywords: "analytics export" },
  { label: "Alerts", href: "/alerts", icon: BellRing, permission: "alerts.view", group: "Management", badge: "alerts", keywords: "warnings low attendance overdue" },
  { label: "AI Assistant", href: "/assistant", icon: Sparkles, permission: "ai.use", group: "Management", shortcut: ["G", "I"], keywords: "ai ask chat insights" },

  { label: "School Setup", href: "/school-setup", icon: Building2, permission: "school.viewSetup", group: "Administration", keywords: "settings academic year subjects holidays" },
  { label: "Year-end Promotion", href: "/promotions", icon: ArrowUpFromLine, permission: "promotions.manage", group: "Administration", keywords: "promote rollover new academic year detain graduate next class session" },
  { label: "Certificates", href: "/certificates", icon: ScrollText, permission: "certificates.manage", group: "Administration", keywords: "transfer certificate tc bonafide character leaving" },
  { label: "Messaging & Payments", href: "/integrations", icon: Plug, permission: "school.manage", group: "Administration", keywords: "whatsapp sms text messages online payment razorpay upi gateway integrations" },
  { label: "User Accounts", href: "/users", icon: UserCog, permission: "users.manage", group: "Administration", keywords: "logins roles" },
  { label: "Audit Log", href: "/audit-log", icon: History, permission: "audit.view", group: "Administration", keywords: "history changes who changed edits" },
  { label: "Help & Support", href: "/help", icon: LifeBuoy, permission: "support.tickets", group: "Administration", badge: "support", keywords: "ticket platform support access request" },
  { label: "Your Plan", href: "/plan", icon: Crown, group: "Administration", keywords: "subscription upgrade modules features", sidebar: false },
  { label: "Account Settings", href: "/account", icon: Settings, group: "Administration", keywords: "profile password preferences", sidebar: false },
];

export function navItemsForRole(role: UserRole, roleCan: (role: UserRole, p: Permission) => boolean) {
  return NAV_ITEMS.filter((item) => !item.permission || roleCan(role, item.permission));
}

export function navGroupsForRole(role: UserRole, roleCan: (role: UserRole, p: Permission) => boolean) {
  const visible = navItemsForRole(role, roleCan).filter((item) => item.sidebar !== false);
  const groups: { name: NavGroup; items: NavItem[] }[] = [];
  for (const groupName of NAV_GROUPS) {
    const items = visible.filter((item) => item.group === groupName);
    if (items.length > 0) groups.push({ name: groupName, items });
  }
  return groups;
}

/**
 * Phone bottom-bar destinations: the four places each role visits most. Hrefs
 * the role can't reach are skipped and the gaps filled from the fallback list.
 */
const MOBILE_TABS: Partial<Record<UserRole, string[]>> = {
  // Later entries fill in for a platform role that can't open an earlier one (Support has no Billing, Billing no Tickets).
  SUPER_ADMIN: ["/dashboard", "/platform/schools", "/platform/tickets", "/platform/billing", "/platform/people", "/platform/insights"],
  SCHOOL_ADMIN: ["/dashboard", "/students", "/attendance/students", "/fees"],
  PRINCIPAL: ["/dashboard", "/students", "/attendance/students", "/fees"],
  VICE_PRINCIPAL: ["/dashboard", "/students", "/attendance/students", "/fees"],
  ACADEMIC_COORDINATOR: ["/dashboard", "/students", "/timetable", "/exams"],
  HR_ADMIN: ["/dashboard", "/staff", "/attendance/staff", "/leave"],
  ACCOUNTANT: ["/dashboard", "/fees", "/students", "/reports"],
  TEACHER: ["/dashboard", "/attendance/students", "/homework", "/timetable"],
  PARENT: ["/dashboard", "/homework", "/fees", "/messages"],
  STUDENT: ["/dashboard", "/timetable", "/homework", "/exams"],
  TRANSPORT_MANAGER: ["/dashboard", "/transport", "/students", "/messages"],
  DRIVER: ["/dashboard", "/transport/trips", "/transport/students", "/transport/vehicle"],
  LIBRARIAN: ["/dashboard", "/library", "/students", "/notices"],
  LAB_ASSISTANT: ["/dashboard", "/labs", "/notices", "/leave"],
};
const MOBILE_TAB_FALLBACK = ["/dashboard", "/students", "/attendance/students", "/homework", "/timetable", "/fees", "/messages", "/tasks", "/notices"];

/** Labels short enough for a 5-up tab bar. */
const MOBILE_TAB_LABELS: Record<string, string> = {
  "/dashboard": "Home",
  "/platform/schools": "Schools",
  "/attendance/students": "Attendance",
  "/attendance/staff": "Attendance",
  "/users": "Users",
  "/audit-log": "Audit",
  "/platform/announcements": "Announce",
  "/platform/tickets": "Tickets",
  "/platform/billing": "Billing",
  "/platform/insights": "Insights",
  "/platform/people": "People",
  "/platform/audit": "Audit",
  "/tasks": "Tasks",
  "/transport/trips": "Trips",
  "/transport/students": "Students",
  "/transport/vehicle": "Vehicle",
  "/exams": "Exams",
};

export function mobileTabsForRole(role: UserRole, roleCan: (role: UserRole, p: Permission) => boolean) {
  const items = navItemsForRole(role, roleCan).filter((item) => item.sidebar !== false);
  const tabs: NavItem[] = [];
  for (const href of [...(MOBILE_TABS[role] ?? []), ...MOBILE_TAB_FALLBACK]) {
    if (tabs.length === 4) break;
    const item = items.find((i) => i.href === href);
    if (item && !tabs.some((t) => t.href === href)) tabs.push({ ...item, label: MOBILE_TAB_LABELS[href] ?? item.label });
  }
  return tabs;
}

/**
 * Which nav item is "current" for a URL. The longest matching href wins, so a
 * nested page highlights its own item rather than a shorter parent's, and
 * items carrying a `?tab=` only win when that tab is actually open.
 */
export function activeNavHref(items: NavItem[], pathname: string, search: URLSearchParams | null): string | null {
  let best: { href: string; score: number } | null = null;
  for (const item of items) {
    const [path, query] = item.href.split("?");
    const pathMatches = pathname === path || pathname.startsWith(`${path}/`);
    if (!pathMatches) continue;
    let score = path.length;
    if (query) {
      const wanted = new URLSearchParams(query);
      const allMatch = [...wanted.entries()].every(([k, v]) => search?.get(k) === v);
      if (!allMatch) continue;
      score += 1000;
    }
    if (!best || score > best.score) best = { href: item.href, score };
  }
  return best?.href ?? null;
}

/** Breadcrumb trail derived from the nav model plus the remaining URL segments. */
export function breadcrumbsFor(items: NavItem[], pathname: string, search: URLSearchParams | null) {
  const activeHref = activeNavHref(items, pathname, search);
  const active = items.find((i) => i.href === activeHref);
  const crumbs: { label: string; href?: string }[] = [];
  if (!active) {
    const seg = pathname.split("/").filter(Boolean)[0];
    if (seg) crumbs.push({ label: prettifySegment(seg) });
    return crumbs;
  }
  const basePath = active.href.split("?")[0];
  crumbs.push({ label: active.label, href: pathname === basePath ? undefined : basePath });
  const rest = pathname.slice(basePath.length).split("/").filter(Boolean);
  rest.forEach((seg, i) => {
    const isId =
      /^[a-z0-9]{20,}$/i.test(seg) ||
      /^c[a-z0-9]{8,}$/.test(seg) ||
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg);
    const label = isId ? "Details" : prettifySegment(seg);
    // Only ID segments are guaranteed to be real pages (detail views);
    // intermediate words like "marks" or "receipts" have no index route.
    const linkable = isId && i < rest.length - 1;
    crumbs.push({ label, href: linkable ? `${basePath}/${rest.slice(0, i + 1).join("/")}` : undefined });
  });
  return crumbs;
}

function prettifySegment(seg: string) {
  const map: Record<string, string> = {
    new: "New",
    edit: "Edit",
    import: "Import",
    report: "Report",
    marks: "Marks",
    "report-card": "Report Card",
    receipts: "Receipt",
    setup: "Setup",
    approvals: "Approvals",
    settings: "Settings",
    teacher: "Teacher View",
    rooms: "Rooms",
    vehicles: "Vehicles",
    drivers: "Drivers",
    routes: "Routes",
    books: "Books",
    sections: "Sections",
    notifications: "Notifications",
    students: "Students",
    "id-cards": "ID Cards",
    salaries: "Salaries",
    runs: "Payroll Run",
    payslips: "Pay Slip",
    schools: "Schools",
    tickets: "Tickets",
    substitutions: "Substitutions",
    "co-scholastic": "Co-scholastic",
  };
  return map[seg] ?? seg.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
