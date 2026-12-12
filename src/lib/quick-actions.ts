import type { Permission } from "@/lib/rbac";
import type { UserRole } from "@prisma/client";
import type { Tone } from "@/lib/tones";
import {
  GraduationCap,
  UserPlus,
  CalendarCheck,
  BookOpen,
  FileText,
  Wallet,
  BarChart3,
  Megaphone,
  CalendarRange,
  School,
  UserSearch,
  type LucideIcon,
} from "lucide-react";

export type QuickAction = {
  id: string;
  label: string;
  description: string;
  href: string;
  icon: LucideIcon;
  tone: Tone;
  permission?: Permission;
  /** Two-key "create" chord, e.g. ["N", "S"] = New Student. */
  shortcut?: [string, string];
};

/** The single source of truth for "create/do" actions across the app. */
export const QUICK_ACTIONS: QuickAction[] = [
  // Super Admin (platform) actions.
  {
    id: "new-school",
    label: "New School",
    description: "Onboard a school with its first admin",
    href: "/platform/schools?new=1",
    icon: School,
    tone: "blue",
    permission: "platform.editSchools",
  },
  {
    id: "platform-announce",
    label: "Send Announcement",
    description: "Message the admins or staff of every school",
    href: "/platform/announcements",
    icon: Megaphone,
    tone: "violet",
    permission: "platform.announce",
  },
  {
    id: "find-person",
    label: "Find a Person",
    description: "Which school is this parent, student or teacher in?",
    href: "/platform/people",
    icon: UserSearch,
    tone: "cyan",
    permission: "platform.support",
  },
  {
    id: "add-student",
    label: "Add Student",
    description: "Enroll a new student",
    href: "/students/new",
    icon: GraduationCap,
    tone: "blue",
    permission: "students.manage",
    shortcut: ["N", "S"],
  },
  {
    id: "add-staff",
    label: "Add Staff",
    description: "Onboard a teacher or employee",
    href: "/staff/new",
    icon: UserPlus,
    tone: "violet",
    permission: "staff.manage",
    shortcut: ["N", "T"],
  },
  {
    id: "mark-attendance",
    label: "Mark Attendance",
    description: "Record today's attendance",
    href: "/attendance/students",
    icon: CalendarCheck,
    tone: "emerald",
    permission: "attendance.student.mark",
    shortcut: ["N", "A"],
  },
  {
    id: "create-homework",
    label: "Create Homework",
    description: "Assign work to a section",
    href: "/homework/new",
    icon: BookOpen,
    tone: "cyan",
    permission: "homework.manage",
    shortcut: ["N", "H"],
  },
  {
    id: "create-exam",
    label: "Create Exam",
    description: "Schedule a new examination",
    href: "/exams/new",
    icon: FileText,
    tone: "amber",
    permission: "exams.manage",
    shortcut: ["N", "E"],
  },
  {
    id: "collect-fee",
    label: "Collect Fee",
    description: "Record a fee payment",
    href: "/fees",
    icon: Wallet,
    tone: "emerald",
    permission: "fees.collect",
    shortcut: ["N", "F"],
  },
  {
    id: "generate-report",
    label: "Generate Report",
    description: "Open the reports library",
    href: "/reports",
    icon: BarChart3,
    tone: "rose",
    permission: "reports.view",
    shortcut: ["N", "R"],
  },
  {
    id: "post-notice",
    label: "Post Notice",
    description: "Announce to school or classes",
    href: "/notices/new",
    icon: Megaphone,
    tone: "blue",
    permission: "notices.manage",
  },
  {
    id: "apply-leave",
    label: "Apply for Leave",
    description: "Request time off",
    href: "/leave",
    icon: CalendarRange,
    tone: "violet",
    permission: "leave.apply",
  },
];

export function quickActionsForRole(role: UserRole, roleCan: (role: UserRole, p: Permission) => boolean) {
  return QUICK_ACTIONS.filter((a) => !a.permission || roleCan(role, a.permission));
}
