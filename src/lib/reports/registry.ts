import "server-only";

import { roleCan, type Access } from "@/lib/rbac";
import { studentAttendanceReport, teacherAttendanceReport } from "./definitions/attendance";
import { feeCollectionReport, outstandingFeesReport } from "./definitions/fees";
import { classPerformanceReport, examPerformanceReport, syllabusProgressReport } from "./definitions/academics";
import { homeworkReport, leaveReport, teacherWorkloadReport } from "./definitions/operations";
import { principalMonthlyReport, studentHistoryReport } from "./definitions/leadership";
import { bookUsageReport, labEquipmentReport, labUsageReport, libraryLoansReport } from "./definitions/facilities";
import type { ReportDefinition } from "./types";

export const REPORTS: ReportDefinition[] = [
  studentAttendanceReport,
  teacherAttendanceReport,
  feeCollectionReport,
  outstandingFeesReport,
  examPerformanceReport,
  classPerformanceReport,
  teacherWorkloadReport,
  leaveReport,
  homeworkReport,
  syllabusProgressReport,
  studentHistoryReport,
  principalMonthlyReport,
  libraryLoansReport,
  bookUsageReport,
  labUsageReport,
  labEquipmentReport,
];

export function findReport(key: string): ReportDefinition | undefined {
  return REPORTS.find((r) => r.key === key);
}

/** A role sees a report only if it holds reports.view AND the underlying data permission. */
export function canViewReport(role: Access, report: ReportDefinition): boolean {
  return roleCan(role, "reports.view") && roleCan(role, report.permission);
}

export function reportsForRole(role: Access): ReportDefinition[] {
  return REPORTS.filter((r) => canViewReport(role, r));
}
