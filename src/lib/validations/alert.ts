import { z } from "zod";

export const alertSettingsSchema = z.object({
  attendanceThresholdPct: z.number().int().min(1, "Enter 1-100").max(100, "Enter 1-100"),
  repeatedAbsenceDays: z.number().int().min(2, "Minimum is 2 days").max(30, "Maximum is 30 days"),
  feeReminderIntervalDays: z.number().int().min(1, "Minimum is 1 day").max(90, "Maximum is 90 days"),
  feeReminderMaxCount: z.number().int().min(1, "Minimum is 1").max(20, "Maximum is 20"),
  examDropPoints: z.number().int().min(1, "Minimum is 1 point").max(100, "Maximum is 100 points"),
});

export type AlertSettingsInput = z.infer<typeof alertSettingsSchema>;
