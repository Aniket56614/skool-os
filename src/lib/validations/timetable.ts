import { z } from "zod";

export const upsertTimetableSlotSchema = z.object({
  sectionId: z.string().min(1),
  periodId: z.string().min(1),
  dayOfWeek: z.coerce.number().int().min(0).max(6),
  subjectId: z.string().min(1, "Select a subject"),
  staffId: z.string().min(1, "Select a teacher"),
  roomId: z.string().optional(),
});
export type UpsertTimetableSlotInput = z.infer<typeof upsertTimetableSlotSchema>;

export const clearTimetableSlotSchema = z.object({
  sectionId: z.string().min(1),
  periodId: z.string().min(1),
  dayOfWeek: z.coerce.number().int().min(0).max(6),
});
export type ClearTimetableSlotInput = z.infer<typeof clearTimetableSlotSchema>;

export const upsertRoomSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "Required").max(60),
  capacity: z.coerce.number().int().min(0).optional(),
});
export type UpsertRoomInput = z.infer<typeof upsertRoomSchema>;
export type UpsertRoomFormInput = z.input<typeof upsertRoomSchema>;

export const upsertTimetablePeriodSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "Required").max(40),
  order: z.coerce.number().int().min(1).max(20),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:mm"),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:mm"),
  isBreak: z.boolean().default(false),
});
export type UpsertTimetablePeriodInput = z.infer<typeof upsertTimetablePeriodSchema>;
export type UpsertTimetablePeriodFormInput = z.input<typeof upsertTimetablePeriodSchema>;

export const saveSectionPlanSchema = z.object({
  sectionId: z.string().min(1),
  rows: z
    .array(
      z.object({
        subjectId: z.string().min(1, "Select a subject"),
        staffId: z.string().nullable(),
        periodsPerWeek: z.coerce.number().int().min(1, "At least 1 period").max(60),
      })
    )
    .max(40)
    .refine((rows) => new Set(rows.map((r) => r.subjectId)).size === rows.length, "Each subject can only be listed once"),
});
export type SaveSectionPlanInput = z.input<typeof saveSectionPlanSchema>;

export const copyDaySchema = z.object({
  sectionId: z.string().min(1),
  fromDay: z.number().int().min(0).max(6),
  toDays: z.array(z.number().int().min(0).max(6)).min(1, "Pick at least one day"),
});
export type CopyDayInput = z.infer<typeof copyDaySchema>;

export const copySectionSchema = z.object({
  fromSectionId: z.string().min(1),
  toSectionId: z.string().min(1),
});
export type CopySectionInput = z.infer<typeof copySectionSchema>;

export const clearSectionSchema = z.object({
  sectionId: z.string().min(1),
  /** Omit to clear the whole week. */
  day: z.number().int().min(0).max(6).optional(),
});
export type ClearSectionInput = z.infer<typeof clearSectionSchema>;

export const autoFillSchema = z.object({
  /** Sections to fill; empty = every section with a plan. */
  sectionIds: z.array(z.string().min(1)),
  /** "fill" keeps what's there and fills the gaps; "replace" starts those sections from empty. */
  mode: z.enum(["fill", "replace"]),
});
export type AutoFillInput = z.infer<typeof autoFillSchema>;

/** An uploaded timetable workbook, read in the browser: sheet name + rows of cell text. */
export const timetableImportSchema = z.object({
  sheets: z
    .array(
      z.object({
        name: z.string().max(100),
        rows: z.array(z.array(z.string().max(300)).max(30)).max(80),
      })
    )
    .min(1, "The file has no sheets.")
    .max(300),
  /** "replace": sections in the file start from empty; "fill": keep their periods, add the rest. */
  mode: z.enum(["replace", "fill"]),
});
export type TimetableImportInput = z.infer<typeof timetableImportSchema>;
