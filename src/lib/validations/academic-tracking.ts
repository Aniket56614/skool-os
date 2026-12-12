import { z } from "zod";

export const createSyllabusUnitSchema = z.object({
  classId: z.string().min(1, "Select a class"),
  subjectId: z.string().min(1, "Select a subject"),
  name: z.string().trim().min(1, "Required").max(150),
  targetDate: z.coerce.date().optional(),
});
export type CreateSyllabusUnitInput = z.infer<typeof createSyllabusUnitSchema>;
export type CreateSyllabusUnitFormInput = z.input<typeof createSyllabusUnitSchema>;

export const updateSyllabusUnitSchema = z.object({
  name: z.string().trim().min(1, "Required").max(150),
  targetDate: z.coerce.date().optional(),
});
export type UpdateSyllabusUnitInput = z.infer<typeof updateSyllabusUnitSchema>;
export type UpdateSyllabusUnitFormInput = z.input<typeof updateSyllabusUnitSchema>;

export const createSyllabusTopicSchema = z.object({
  unitId: z.string().min(1),
  name: z.string().trim().min(1, "Required").max(150),
});
export type CreateSyllabusTopicInput = z.infer<typeof createSyllabusTopicSchema>;

export const toggleSyllabusTopicSchema = z.object({
  topicId: z.string().min(1),
  isCompleted: z.boolean(),
});
export type ToggleSyllabusTopicInput = z.infer<typeof toggleSyllabusTopicSchema>;

export const reorderSyllabusItemSchema = z.object({
  id: z.string().min(1),
  direction: z.enum(["up", "down"]),
});
export type ReorderSyllabusItemInput = z.infer<typeof reorderSyllabusItemSchema>;
