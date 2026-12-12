import "server-only";

import { prisma } from "@/lib/db";

export type AlertThresholds = {
  attendanceThresholdPct: number;
  repeatedAbsenceDays: number;
  feeReminderIntervalDays: number;
  feeReminderMaxCount: number;
  examDropPoints: number;
};

export const DEFAULT_ALERT_THRESHOLDS: AlertThresholds = {
  attendanceThresholdPct: 75,
  repeatedAbsenceDays: 3,
  feeReminderIntervalDays: 7,
  feeReminderMaxCount: 4,
  examDropPoints: 10,
};

export async function getAlertThresholds(schoolId: string): Promise<AlertThresholds> {
  const row = await prisma.alertSetting.findUnique({ where: { schoolId } });
  if (!row) return DEFAULT_ALERT_THRESHOLDS;
  return {
    attendanceThresholdPct: row.attendanceThresholdPct,
    repeatedAbsenceDays: row.repeatedAbsenceDays,
    feeReminderIntervalDays: row.feeReminderIntervalDays,
    feeReminderMaxCount: row.feeReminderMaxCount,
    examDropPoints: row.examDropPoints,
  };
}
