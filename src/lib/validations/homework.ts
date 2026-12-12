import { z } from "zod";
import { pendingAttachmentSchema } from "./attachment";

export const homeworkSchema = z.object({
  /** Creating can target several sections at once (one homework each); editing takes exactly one. */
  sectionIds: z.array(z.string().min(1)).min(1, "Select at least one section").max(40),
  subjectId: z.string().min(1, "Select a subject"),
  title: z.string().trim().min(1, "Required").max(150),
  instructions: z.string().trim().max(2000).optional(),
  dueDate: z.coerce.date({ error: "Pick a due date" }),
});
export type HomeworkInput = z.infer<typeof homeworkSchema>;
export type HomeworkFormInput = z.input<typeof homeworkSchema>;

export const submitHomeworkSchema = z.object({
  homeworkId: z.string().min(1),
  notes: z.string().trim().max(500).optional(),
  attachments: z.array(pendingAttachmentSchema).max(5).default([]),
});
export type SubmitHomeworkInput = z.input<typeof submitHomeworkSchema>;

export const setStudentSubmissionSchema = z.object({
  homeworkId: z.string().min(1),
  studentId: z.string().min(1),
  submitted: z.boolean(),
});
export type SetStudentSubmissionInput = z.infer<typeof setStudentSubmissionSchema>;

export const reviewSubmissionSchema = z.object({
  homeworkId: z.string().min(1),
  studentId: z.string().min(1),
  grade: z.string().trim().max(20).optional(),
  feedback: z.string().trim().max(1000).optional(),
});
export type ReviewSubmissionInput = z.infer<typeof reviewSubmissionSchema>;

export const homeworkLoadSchema = z.object({
  sectionIds: z.array(z.string().min(1)).min(1).max(40),
  dueDate: z.coerce.date(),
  excludeHomeworkId: z.string().optional(),
});
export type HomeworkLoadInput = z.input<typeof homeworkLoadSchema>;
