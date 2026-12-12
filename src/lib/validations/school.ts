import { z } from "zod";
import { nameSchema, optionalEmailSchema, optionalIndianPhoneSchema, pincodeSchema } from "./common";
import { uploadedFileUrl } from "./upload-url";

export const schoolProfileSchema = z.object({
  name: nameSchema,
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().max(100).optional(),
  state: z.string().trim().max(100).optional(),
  pincode: z.union([pincodeSchema, z.literal("")]).optional(),
  phone: optionalIndianPhoneSchema,
  email: optionalEmailSchema,
  website: z.union([z.string().trim().url(), z.literal("")]).optional(),
  workingDays: z.array(z.number().int().min(0).max(6)).min(1, "Select at least one working day"),
  teachersCanEditAttendance: z.boolean(),
});
export type SchoolProfileInput = z.infer<typeof schoolProfileSchema>;

export const academicYearSchema = z
  .object({
    name: z.string().trim().min(4, "e.g. 2025-2026").max(20),
    startDate: z.coerce.date(),
    endDate: z.coerce.date(),
  })
  .refine((data) => data.endDate > data.startDate, {
    message: "End date must be after start date",
    path: ["endDate"],
  });
export type AcademicYearInput = z.infer<typeof academicYearSchema>;
export type AcademicYearFormInput = z.input<typeof academicYearSchema>;

export const schoolLogoSchema = z.object({
  logoUrl: z.union([uploadedFileUrl("Upload the logo through the app."), z.null()]),
});
export type SchoolLogoInput = z.infer<typeof schoolLogoSchema>;

export const departmentSchema = z.object({ name: nameSchema });
export type DepartmentInput = z.infer<typeof departmentSchema>;

export const schoolClassSchema = z.object({
  name: nameSchema,
  order: z.coerce.number().int().min(0).default(0),
});

/** Several classes at once — the "start from a standard list" shortcut. */
export const schoolClassesSchema = z.object({
  names: z.array(nameSchema).min(1, "Add at least one class").max(30),
});
export type SchoolClassesInput = z.infer<typeof schoolClassesSchema>;

export const sectionSchema = z.object({
  classId: z.string().min(1, "Select a class"),
  name: nameSchema,
  classTeacherId: z.string().optional(),
});

/** Several sections for one class at once ("A, B, C"). */
export const sectionsSchema = z.object({
  classId: z.string().min(1, "Select a class"),
  names: z.array(z.string().trim().min(1).max(20)).min(1, "Enter at least one section").max(26),
});
export type SectionsInput = z.infer<typeof sectionsSchema>;

export const subjectSchema = z.object({
  name: nameSchema,
  code: z
    .string()
    .trim()
    .min(1, "Required")
    .max(20)
    .transform((v) => v.toUpperCase()),
  departmentId: z.string().optional(),
});
export type SubjectInput = z.infer<typeof subjectSchema>;

export const houseSchema = z.object({
  name: nameSchema,
  color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Pick a valid color"),
});
export type HouseInput = z.infer<typeof houseSchema>;

/** Longest break a single entry may cover (one row is stored per day). */
export const MAX_HOLIDAY_DAYS = 62;

export const holidaySchema = z
  .object({
    name: nameSchema,
    date: z.coerce.date(),
    /** Last day of a multi-day break (inclusive); omit for a single day. */
    endDate: z.coerce.date().optional(),
    academicYearId: z.string().optional(),
  })
  .refine((d) => !d.endDate || d.endDate >= d.date, { message: "End date can't be before the start date", path: ["endDate"] })
  .refine((d) => !d.endDate || (d.endDate.getTime() - d.date.getTime()) / 86_400_000 < MAX_HOLIDAY_DAYS, {
    message: `A break can be at most ${MAX_HOLIDAY_DAYS} days`,
    path: ["endDate"],
  });
export type HolidayInput = z.infer<typeof holidaySchema>;
