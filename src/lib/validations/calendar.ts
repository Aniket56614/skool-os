import { z } from "zod";

// Forms post plain strings (FormDialog), so everything is validated as text and converted in the action.
const isoDate = (message: string) => z.string({ message }).trim().regex(/^\d{4}-\d{2}-\d{2}$/, message);
const optionalTime = z
  .string()
  .trim()
  .refine((v) => !v || /^\d{2}:\d{2}$/.test(v), "Use a time like 09:30")
  .optional();

export const eventSchema = z
  .object({
    title: z.string({ message: "Give the event a name" }).trim().min(1, "Give the event a name").max(120, "Keep the name under 120 characters"),
    type: z.enum(["GENERAL", "MEETING", "SPORTS", "CULTURAL", "CELEBRATION", "COMPETITION", "TRIP", "OTHER"], { message: "Pick a type" }),
    audience: z.enum(["EVERYONE", "STAFF", "FAMILIES"], { message: "Pick who it's for" }),
    startDate: isoDate("Enter the start date"),
    endDate: z.string().trim().optional(),
    startTime: optionalTime,
    endTime: optionalTime,
    location: z.string().trim().max(120).optional(),
    classIds: z.string().trim().optional(),
    description: z.string().trim().max(2000, "Keep the details under 2000 characters").optional(),
    notify: z.enum(["yes", "no"]).optional(),
  })
  .refine((v) => !v.endDate || v.endDate >= v.startDate, { message: "The end date can't be before the start date", path: ["endDate"] })
  .refine((v) => !v.startTime || !v.endTime || v.endTime > v.startTime, { message: "The end time must be after the start time", path: ["endTime"] });
