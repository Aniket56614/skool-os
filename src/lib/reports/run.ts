import "server-only";

import { prisma } from "@/lib/db";
import type { SessionPayload } from "@/lib/auth/session";
import { LAB_TYPE_LABELS } from "@/lib/labs";
import { isoDay, todayUtc } from "./helpers";
import { canViewReport, findReport } from "./registry";
import type { FilterDef, ReportDefinition, ReportResult } from "./types";

export type FilterOption = { value: string; label: string };
export type FilterOptions = Record<string, FilterOption[]>;

export const MAX_ROWS_ON_SCREEN = 2000;

function applyDefaults(filters: FilterDef[], raw: Record<string, string>): Record<string, string> {
  const today = todayUtc();
  const params: Record<string, string> = {};
  for (const f of filters) {
    const value = raw[f.name]?.trim();
    if (value) {
      params[f.name] = value;
      continue;
    }
    if (f.default === "today") params[f.name] = isoDay(today);
    else if (f.default === "monthStart") params[f.name] = isoDay(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)));
    else if (f.default === "thisMonth") params[f.name] = isoDay(today).slice(0, 7);
  }
  return params;
}

async function currentAcademicYearId(schoolId: string): Promise<string | null> {
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { currentAcademicYearId: true } });
  if (school?.currentAcademicYearId) return school.currentAcademicYearId;
  const latest = await prisma.academicYear.findFirst({ where: { schoolId }, orderBy: { startDate: "desc" }, select: { id: true } });
  return latest?.id ?? null;
}

export type ReportRun =
  | { ok: true; report: ReportDefinition; params: Record<string, string>; result: ReportResult }
  | { ok: false; status: 403 | 404; error: string };

/** Single entry point shared by the report page and the CSV export, so both enforce identical access rules. */
export async function runReport(
  key: string,
  session: SessionPayload,
  rawParams: Record<string, string>
): Promise<ReportRun> {
  const report = findReport(key);
  if (!report) return { ok: false, status: 404, error: "Report not found." };
  if (!session.schoolId || !canViewReport(session, report)) {
    return { ok: false, status: 403, error: "You do not have access to this report." };
  }

  const params = applyDefaults(report.filters, rawParams);
  const academicYearId = await currentAcademicYearId(session.schoolId);
  const result = await report.run({ schoolId: session.schoolId, params, academicYearId });
  return { ok: true, report, params, result };
}

const STATIC_OPTIONS: Record<string, FilterOption[]> = {
  leaveStatus: ["PENDING", "APPROVED", "REJECTED", "CANCELLED"].map((s) => ({ value: s, label: s.charAt(0) + s.slice(1).toLowerCase() })),
  payMode: ["CASH", "CHEQUE", "BANK_TRANSFER", "UPI", "CARD", "ONLINE_GATEWAY"].map((m) => ({
    value: m,
    label: m.replace("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()),
  })),
  yesNo: [{ value: "yes", label: "Yes" }],
  gender: [
    { value: "MALE", label: "Boys" },
    { value: "FEMALE", label: "Girls" },
    { value: "OTHER", label: "Other" },
  ],
  labTypes: Object.entries(LAB_TYPE_LABELS).map(([value, label]) => ({ value, label })),
  loanStatus: [
    { value: "ISSUED", label: "On loan" },
    { value: "OVERDUE", label: "Overdue" },
    { value: "RETURNED", label: "Returned" },
    { value: "LOST", label: "Lost" },
  ],
};

export async function loadFilterOptions(schoolId: string, filters: FilterDef[]): Promise<FilterOptions> {
  const sources = new Set(filters.map((f) => f.source).filter((s): s is NonNullable<typeof s> => !!s));
  const options: FilterOptions = { ...STATIC_OPTIONS };

  if (sources.has("classes")) {
    const classes = await prisma.schoolClass.findMany({ where: { schoolId }, orderBy: { order: "asc" }, select: { id: true, name: true } });
    options.classes = classes.map((c) => ({ value: c.id, label: c.name }));
  }
  if (sources.has("exams")) {
    const yearId = await currentAcademicYearId(schoolId);
    const exams = await prisma.exam.findMany({
      where: { schoolId, ...(yearId ? { academicYearId: yearId } : {}) },
      orderBy: { startDate: "desc" },
      select: { id: true, name: true },
    });
    options.exams = exams.map((e) => ({ value: e.id, label: e.name }));
  }
  if (sources.has("subjects")) {
    const subjects = await prisma.subject.findMany({ where: { schoolId }, orderBy: { name: "asc" }, select: { id: true, name: true } });
    options.subjects = subjects.map((s) => ({ value: s.id, label: s.name }));
  }
  if (sources.has("departments")) {
    const departments = await prisma.department.findMany({ where: { schoolId }, orderBy: { name: "asc" }, select: { id: true, name: true } });
    options.departments = departments.map((d) => ({ value: d.id, label: d.name }));
  }
  if (sources.has("leaveTypes")) {
    const types = await prisma.leaveType.findMany({ where: { schoolId }, orderBy: { name: "asc" }, select: { id: true, name: true } });
    options.leaveTypes = types.map((t) => ({ value: t.id, label: t.name }));
  }
  if (sources.has("librarySections")) {
    const sections = await prisma.librarySection.findMany({ where: { schoolId }, orderBy: { name: "asc" }, select: { id: true, name: true } });
    options.librarySections = sections.map((s) => ({ value: s.id, label: s.name }));
  }
  if (sources.has("labs")) {
    const labs = await prisma.lab.findMany({ where: { schoolId }, orderBy: { name: "asc" }, select: { id: true, name: true } });
    options.labs = labs.map((l) => ({ value: l.id, label: l.name }));
  }
  for (const f of filters) if (f.options) options[`filter:${f.name}`] = f.options;
  return options;
}

/** Options for a filter: its own inline list, else its shared source. */
export function optionsFor(filter: FilterDef, options: FilterOptions): FilterOption[] {
  return options[`filter:${filter.name}`] ?? options[filter.source ?? ""] ?? [];
}

/** The current academic year's dates, for the "This year" date preset. */
export async function academicYearRange(schoolId: string): Promise<{ from: string; to: string } | null> {
  const id = await currentAcademicYearId(schoolId);
  if (!id) return null;
  const year = await prisma.academicYear.findUnique({ where: { id }, select: { startDate: true, endDate: true } });
  return year ? { from: isoDay(year.startDate), to: isoDay(year.endDate) } : null;
}
