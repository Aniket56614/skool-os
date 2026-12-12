import type { Permission } from "@/lib/rbac";

export type Cell = string | number | null;

/** Meaning-only colours: good / needs attention / problem / informational / plain. */
export type Signal = "good" | "warn" | "bad" | "info" | "neutral";

/**
 * Colours a numeric cell by threshold. With `higherIsBetter` (the default),
 * values >= good are good, >= warn need attention, anything lower is bad.
 */
export type CellScale = { good: number; warn: number; higherIsBetter?: boolean };

export type ReportColumn = {
  key: string;
  label: string;
  /** How the table displays raw cell values. The Excel export always uses the raw value. */
  format?: "money" | "percent" | "number" | "date" | "badge";
  align?: "left" | "right";
  /** Percent columns: draw a small meter beside the value. */
  meter?: boolean;
  scale?: CellScale;
  /** Row key holding a URL; the cell becomes a link to it. */
  linkKey?: string;
  /** Hidden on narrow screens' stacked cards when the column is secondary. */
  secondary?: boolean;
};

export type KpiDelta = {
  label: string;
  direction: "up" | "down" | "flat";
  /** true = good news, false = bad news, null = neither. */
  good: boolean | null;
  comparison: string;
};

export type ReportKpi = {
  label: string;
  value: string;
  hint?: string;
  signal?: Signal;
  delta?: KpiDelta;
};

/** A finding written in words — what the numbers mean and what to do next. */
export type ReportInsight = {
  signal: Signal;
  title: string;
  detail?: string;
  action?: { label: string; href: string };
};

export type ChartPoint = { label: string; value: number | null; hint?: string };

export type ReportChart = {
  id: string;
  title: string;
  description?: string;
  format?: "money" | "percent" | "number";
  /** Full row width instead of half. */
  wide?: boolean;
} & (
  | { kind: "trend"; points: ChartPoint[]; target?: { value: number; label: string } }
  | { kind: "columns"; points: ChartPoint[] }
  | { kind: "ranked"; items: { label: string; sublabel?: string; value: number; href?: string }[]; max?: number; scale?: CellScale }
  | { kind: "segments"; items: { label: string; value: number; signal: Signal }[]; unit?: string }
);

export type ReportResult = {
  columns: ReportColumn[];
  rows: Record<string, Cell>[];
  kpis?: ReportKpi[];
  insights?: ReportInsight[];
  charts?: ReportChart[];
  /** Footer row of the table (and last row of the export). */
  totals?: Record<string, Cell>;
  /** Rows with a truthy `_flag` can be isolated with this toggle label. */
  flagLabel?: string;
  /** Short lines describing the scope, e.g. "1 Oct – 13 Oct 2026". */
  scope?: string[];
  note?: string;
};

export type FilterOptionSource =
  | "classes"
  | "exams"
  | "subjects"
  | "departments"
  | "leaveTypes"
  | "leaveStatus"
  | "payMode"
  | "yesNo"
  | "loanStatus"
  | "labs"
  | "labTypes"
  | "librarySections"
  | "gender";

export type FilterDef = {
  name: string;
  label: string;
  type: "date" | "month" | "text" | "number" | "select";
  source?: FilterOptionSource;
  /** Report-specific choices (used instead of `source`). */
  options?: { value: string; label: string }[];
  /** Applied when the param is absent. */
  default?: "monthStart" | "today" | "thisMonth";
  placeholder?: string;
};

export type ReportContext = {
  schoolId: string;
  params: Record<string, string>;
  academicYearId: string | null;
};

export type ReportCategory = "Students" | "Staff" | "Finance" | "Academics" | "Leadership" | "Library & Labs";

export type ReportDefinition = {
  key: string;
  title: string;
  description: string;
  /** Questions this report answers — shown on the catalogue card. */
  answers: string[];
  category: ReportCategory;
  permission: Permission;
  filters: FilterDef[];
  run: (ctx: ReportContext) => Promise<ReportResult>;
};
