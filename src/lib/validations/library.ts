import { z } from "zod";

// Forms post plain strings, so numbers and dates are validated as text and converted in the action.
const optionalText = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters`).optional();
const optionalDate = z
  .string()
  .trim()
  .optional()
  .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Enter a valid date");
const money = (label: string) =>
  z.coerce.number({ message: `Enter the ${label}` }).min(0, `${label[0].toUpperCase()}${label.slice(1)} can't be negative`).max(100000, `${label[0].toUpperCase()}${label.slice(1)} is too large`);

export const bookSchema = z.object({
  title: z.string().trim().min(1, "Enter the title").max(200),
  author: z.string().trim().min(1, "Enter the author").max(120),
  isbn: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^[0-9Xx-]{10,17}$/.test(v), "Enter a valid ISBN (10 or 13 digits)"),
  publisher: optionalText(120),
  sectionId: z.string().trim().optional(),
  /** Comma-separated class ids; empty = all classes. */
  classIds: z.string().trim().optional(),
  shelf: optionalText(30),
  totalCopies: z.coerce.number({ message: "Enter the number of copies" }).int("Copies must be a whole number").min(1, "At least 1 copy").max(10000, "That's too many copies"),
});

export const sectionSchema = z.object({
  name: z.string().trim().min(1, "Enter the section name").max(60),
  location: optionalText(80),
  description: optionalText(200),
});

export const issueSchema = z.object({
  borrowerType: z.enum(["STUDENT", "STAFF"]),
  borrowerCode: z.string().trim().min(1, "Enter the admission number or employee ID"),
  dueOn: optionalDate,
  notes: optionalText(200),
});

export const returnSchema = z.object({
  outcome: z.enum(["RETURNED", "LOST"]),
  fineAmount: money("fine"),
  finePaid: z.enum(["true", "false"]),
  notes: optionalText(200),
});

export const librarySettingsSchema = z.object({
  libraryLoanDays: z.coerce.number({ message: "Enter the loan period" }).int("Loan period must be whole days").min(1, "At least 1 day").max(365, "At most 365 days"),
  libraryFinePerDay: money("fine per day"),
});

export type FormValues = Record<string, string>;
