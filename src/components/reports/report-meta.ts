import { createElement } from "react";
import {
  BookOpen,
  BookOpenCheck,
  Briefcase,
  CalendarCheck2,
  CalendarOff,
  ClipboardList,
  FlaskConical,
  GraduationCap,
  IdCard,
  LayoutList,
  Microscope,
  NotebookPen,
  Presentation,
  ReceiptIndianRupee,
  Trophy,
  UserCheck,
  Wallet,
  type LucideIcon,
  type LucideProps,
} from "lucide-react";
import { statusTone } from "@/components/shared/status-badge";
import type { Tone } from "@/lib/tones";
import type { CellScale, ReportCategory, Signal } from "@/lib/reports/types";

export const REPORT_ICONS: Record<string, LucideIcon> = {
  "student-attendance": CalendarCheck2,
  "teacher-attendance": UserCheck,
  "fee-collection": ReceiptIndianRupee,
  "outstanding-fees": Wallet,
  "exam-performance": Trophy,
  "class-performance": GraduationCap,
  "teacher-workload": Briefcase,
  leave: CalendarOff,
  homework: NotebookPen,
  "syllabus-progress": ClipboardList,
  "student-history": IdCard,
  "principal-monthly": Presentation,
  "library-loans": BookOpenCheck,
  "library-book-usage": BookOpen,
  "lab-usage": FlaskConical,
  "lab-equipment": Microscope,
};

export function reportIcon(key: string): LucideIcon {
  return REPORT_ICONS[key] ?? LayoutList;
}

/** Renders a report's icon (a stable component, so lists can render icons per item). */
export function ReportIcon({ reportKey, ...props }: LucideProps & { reportKey: string }) {
  return createElement(reportIcon(reportKey), props);
}

export const CATEGORY_ORDER: ReportCategory[] = ["Leadership", "Students", "Academics", "Staff", "Finance", "Library & Labs"];

export const CATEGORY_BLURBS: Record<ReportCategory, string> = {
  Leadership: "The month at a glance and where to focus next.",
  Students: "Attendance standing and one-student profiles for parent meetings.",
  Academics: "Results, syllabus pace and homework completion.",
  Staff: "Staff attendance, leave and how fairly the timetable is shared.",
  Finance: "Collections, dues and who to follow up with.",
  "Library & Labs": "Loans, stock, usage and repairs.",
};

export const SIGNAL_TONE: Record<Signal, Tone> = {
  good: "emerald",
  warn: "amber",
  bad: "rose",
  info: "cyan",
  neutral: "neutral",
};

/** Report-specific badge words, with the shared status map as the fallback. */
const BADGE_SIGNALS: Record<string, Signal> = {
  Regular: "good",
  Watch: "warn",
  "At risk": "bad",
  Complete: "good",
  "On track": "info",
  Behind: "bad",
  Heavy: "warn",
  Balanced: "good",
  Light: "info",
  Improved: "good",
  Declined: "bad",
  Steady: "neutral",
  Overdue: "bad",
  "On loan": "info",
  Returned: "good",
  Lost: "bad",
  "All copies out": "warn",
  "Never borrowed": "neutral",
  Available: "good",
  "In use": "good",
  Idle: "warn",
  Closed: "neutral",
  Checked: "good",
  "Check due": "warn",
};

export function badgeTone(value: string): Tone {
  const s = BADGE_SIGNALS[value];
  return s ? SIGNAL_TONE[s] : statusTone(value.replace(/ /g, "_"));
}

export function scaleSignal(value: number | null, scale: CellScale): Signal {
  if (value === null) return "neutral";
  const hib = scale.higherIsBetter ?? true;
  if (hib ? value >= scale.good : value <= scale.good) return "good";
  if (hib ? value >= scale.warn : value <= scale.warn) return "warn";
  return "bad";
}

/** Fill colour for a mark that carries status meaning. */
export const SIGNAL_FILL: Record<Signal, string> = {
  good: "bg-emerald",
  warn: "bg-amber",
  bad: "bg-rose",
  info: "bg-cyan",
  neutral: "bg-muted-foreground/50",
};

export function formatValue(value: number, format: "money" | "percent" | "number" | undefined, compact = false): string {
  if (format === "percent") return `${value}%`;
  if (format === "money") {
    if (compact) {
      const a = Math.abs(value);
      if (a >= 1e7) return `₹${Math.round(value / 1e6) / 10}Cr`;
      if (a >= 1e5) return `₹${Math.round(value / 1e4) / 10}L`;
      if (a >= 1e3) return `₹${Math.round(value / 100) / 10}K`;
    }
    return `₹${Math.round(value).toLocaleString("en-IN")}`;
  }
  if (compact && Math.abs(value) >= 1000) return new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(value);
  return value.toLocaleString("en-IN");
}
