import { z } from "zod";

export const taskStatusSchema = z.enum(["PENDING", "IN_PROGRESS", "SUBMITTED", "REVIEWED", "APPROVED", "REJECTED", "DONE"]);
export const taskTypeSchema = z.enum(["APPROVAL", "GENERAL"]);
export const taskPrioritySchema = z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]);

export const taskSchema = z.object({
  title: z.string().trim().min(1, "Required").max(150),
  description: z.string().trim().max(1000).optional(),
  type: taskTypeSchema.default("GENERAL"),
  priority: taskPrioritySchema.default("MEDIUM"),
  assignedToId: z.string().optional(),
  dueDate: z.coerce.date().optional(),
});
export type TaskInput = z.infer<typeof taskSchema>;
export type TaskFormInput = z.input<typeof taskSchema>;

export const taskStatusUpdateSchema = z.object({
  status: taskStatusSchema,
  /** Optional reason posted as a comment alongside the change (e.g. why it was rejected). */
  note: z.string().trim().max(1000).optional(),
});

export const taskCommentSchema = z.object({
  taskId: z.string().min(1),
  body: z.string().trim().min(1, "Required").max(1000),
});
export type TaskCommentInput = z.infer<typeof taskCommentSchema>;
