import { z } from "zod";

const time = (message: string) => z.string({ message }).trim().regex(/^\d{2}:\d{2}$/, message);

export const ptmSessionSchema = z
  .object({
    title: z.string({ message: "Give the meeting a name" }).trim().min(1, "Give the meeting a name").max(120),
    date: z.string({ message: "Pick the date" }).trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the date"),
    startTime: time("Enter when meetings start"),
    endTime: time("Enter when meetings end"),
    slotMinutes: z.coerce.number({ message: "Enter the minutes per family" }).int().min(5, "Give each family at least 5 minutes").max(60, "Keep slots to an hour or less"),
    sectionIds: z.string().trim().optional(),
    instructions: z.string().trim().max(1500).optional(),
    notify: z.enum(["yes", "no"]).optional(),
  })
  .refine((v) => v.endTime > v.startTime, { message: "Meetings must end after they start", path: ["endTime"] });

export const ptmBookingSchema = z.object({
  studentId: z.string({ message: "Pick the child" }).min(1, "Pick the child"),
  slotTime: z.string({ message: "Pick a time" }).trim().regex(/^\d{2}:\d{2}$/, "Pick a time"),
  parentNote: z.string().trim().max(500, "Keep the note under 500 characters").optional(),
});

export const ptmNoteSchema = z.object({
  teacherNote: z.string().trim().max(2000, "Keep the notes under 2000 characters").optional(),
  status: z.enum(["BOOKED", "ATTENDED", "NO_SHOW"]).optional(),
});
