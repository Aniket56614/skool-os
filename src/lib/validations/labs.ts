import { z } from "zod";

// Forms post plain strings, so numbers and dates are validated as text and converted in the action.
const optionalText = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters`).optional();
const time = (label: string) => z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, `Enter the ${label} as HH:MM`);

export const labSchema = z.object({
  name: z.string().trim().min(2, "Enter a lab name").max(60),
  type: z.enum(["COMPUTER", "PHYSICS", "CHEMISTRY", "BIOLOGY", "LANGUAGE", "OTHER"]),
  location: optionalText(60),
  capacity: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 500), "Capacity must be a whole number from 1 to 500"),
  inChargeId: z.string().trim().optional(),
  notes: optionalText(300),
  isActive: z.enum(["true", "false"]),
});

export const equipmentSchema = z
  .object({
    name: z.string().trim().min(1, "Enter the item name").max(80),
    quantity: z.coerce.number({ message: "Enter the quantity" }).int("Quantity must be a whole number").min(0, "Quantity can't be negative").max(100000),
    damagedQuantity: z.coerce.number({ message: "Enter how many are damaged" }).int("Must be a whole number").min(0, "Can't be negative").max(100000),
    lastCheckedOn: z
      .string()
      .trim()
      .optional()
      .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Enter a valid date"),
    notes: optionalText(200),
  })
  .refine((d) => d.damagedQuantity <= d.quantity, { message: "Damaged can't be more than the total quantity", path: ["damagedQuantity"] });

export const bookingSchema = z
  .object({
    date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date"),
    startTime: time("start time"),
    endTime: time("end time"),
    sectionId: z.string().trim().optional(),
    purpose: z.string().trim().min(2, "Say what the session is for").max(120),
  })
  .refine((d) => d.endTime > d.startTime, { message: "End time must be after the start time", path: ["endTime"] });

export type FormValues = Record<string, string>;
