import { z } from "zod";

export const QUESTION_LEVELS = ["Easy", "Medium", "Hard"] as const;
export const questionSchema = z.object({
  classId: z.string().min(1), subjectId: z.string().min(1),
  chapter: z.string().trim().min(1, "Enter a chapter.").max(120),
  text: z.string().trim().min(3, "Enter the question.").max(5000),
  answer: z.string().trim().min(1, "Enter an answer or marking guidance.").max(5000),
  difficulty: z.enum(QUESTION_LEVELS), marks: z.coerce.number().int().min(1).max(100),
});
export const paperSchema = z.object({
  title: z.string().trim().min(3).max(150), classId: z.string().min(1), subjectId: z.string().min(1),
  durationMinutes: z.coerce.number().int().min(5).max(360),
  questionIds: z.array(z.string().min(1)).min(1, "Choose at least one question.").max(100).refine(ids => new Set(ids).size === ids.length, "A question can only appear once."),
});
export const paperItemSchema = z.object({ id: z.string(), text: z.string(), answer: z.string(), marks: z.number().int().positive() });
export type PaperItem = z.infer<typeof paperItemSchema>;
export type BankQuestion = z.infer<typeof questionSchema> & { id: string; createdById: string };
export const totalPaperMarks = (items: Pick<PaperItem, "marks">[]) => items.reduce((sum, q) => sum + q.marks, 0);
