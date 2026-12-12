import { z } from "zod";
import { pendingAttachmentSchema } from "./attachment";

export const submitLeaveRequestSchema = z
  .object({
    leaveTypeId: z.string().min(1, "Select a leave type"),
    startDate: z.coerce.date(),
    endDate: z.coerce.date(),
    reason: z.string().trim().min(1, "Reason is required").max(500),
    attachments: z.array(pendingAttachmentSchema).max(5, "Attach at most 5 files").default([]),
  })
  .refine((data) => data.endDate >= data.startDate, {
    message: "End date must be on or after the start date",
    path: ["endDate"],
  });
export type SubmitLeaveRequestInput = z.infer<typeof submitLeaveRequestSchema>;
export type SubmitLeaveRequestFormInput = z.input<typeof submitLeaveRequestSchema>;

export const reviewLeaveRequestSchema = z.object({
  id: z.string().min(1),
  decision: z.enum(["APPROVED", "REJECTED"]),
  reviewComment: z.string().trim().max(500).optional(),
});
export type ReviewLeaveRequestInput = z.infer<typeof reviewLeaveRequestSchema>;

export const cancelLeaveRequestSchema = z.object({ id: z.string().min(1) });
export type CancelLeaveRequestInput = z.infer<typeof cancelLeaveRequestSchema>;

export const upsertLeaveTypeSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "Required").max(60),
  defaultAnnualQuota: z.coerce.number().int().min(0).max(365),
  isActive: z.boolean().default(true),
  /** False = loss of pay: approved days of this type are deducted in payroll. */
  isPaid: z.boolean().default(true),
});
export type UpsertLeaveTypeInput = z.infer<typeof upsertLeaveTypeSchema>;
export type UpsertLeaveTypeFormInput = z.input<typeof upsertLeaveTypeSchema>;

export const setLeaveBalanceSchema = z.object({
  staffId: z.string().min(1),
  leaveTypeId: z.string().min(1),
  allocated: z.coerce.number().int().min(0).max(365),
});
export type SetLeaveBalanceInput = z.infer<typeof setLeaveBalanceSchema>;
export type SetLeaveBalanceFormInput = z.input<typeof setLeaveBalanceSchema>;

export const submitStudentLeaveRequestSchema = z
  .object({
    studentId: z.string().min(1, "Select a child"),
    startDate: z.coerce.date(),
    endDate: z.coerce.date(),
    reason: z.string().trim().min(1, "Reason is required").max(500),
    attachments: z.array(pendingAttachmentSchema).max(5, "Attach at most 5 files").default([]),
  })
  .refine((data) => data.endDate >= data.startDate, {
    message: "End date must be on or after the start date",
    path: ["endDate"],
  });
export type SubmitStudentLeaveRequestInput = z.infer<typeof submitStudentLeaveRequestSchema>;
export type SubmitStudentLeaveRequestFormInput = z.input<typeof submitStudentLeaveRequestSchema>;
