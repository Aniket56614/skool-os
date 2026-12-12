import { z } from "zod";
import { emailSchema, nameSchema, optionalEmailSchema, optionalIndianPhoneSchema } from "./common";

export const createSchoolSchema = z.object({
  schoolName: nameSchema,
  city: z.string().trim().max(100).optional(),
  state: z.string().trim().max(100).optional(),
  adminFirstName: nameSchema,
  adminLastName: nameSchema,
  adminEmail: emailSchema,
  adminPhone: optionalIndianPhoneSchema,
  plan: z.enum(["BASIC", "STANDARD", "ADVANCED"]),
});
export type CreateSchoolInput = z.infer<typeof createSchoolSchema>;

const optionalText = (max: number) => z.string().trim().max(max).optional();

/** Indian GSTIN: 2-digit state code, PAN, entity number, Z, check character. */
export const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export const schoolProfileSchema = z.object({
  name: nameSchema,
  address: optionalText(300),
  city: optionalText(100),
  state: optionalText(100),
  pincode: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^\d{6}$/.test(v), "Enter a valid 6-digit PIN code"),
  phone: optionalIndianPhoneSchema,
  email: optionalEmailSchema,
  website: optionalText(200),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .refine((v) => !v || GSTIN.test(v), "Enter a valid 15-character GSTIN"),
});
export type SchoolProfileInput = z.infer<typeof schoolProfileSchema>;

const optionalLimit = z.number().int().min(1, "Must be at least 1").max(1_000_000).nullable();

export const schoolSubscriptionSchema = z.object({
  plan: z.enum(["BASIC", "STANDARD", "ADVANCED"]),
  /** YYYY-MM-DD, or empty for a plan that never expires. */
  planExpiresOn: z
    .string()
    .trim()
    .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Enter a valid date"),
  planIsTrial: z.boolean(),
  /** Gated module keys the school should have; the server stores the difference from the plan. */
  modules: z.array(z.string()).max(50),
  maxStudents: optionalLimit,
  maxStaff: optionalLimit,
  maxStorageMb: optionalLimit,
});
export type SchoolSubscriptionInput = z.infer<typeof schoolSubscriptionSchema>;

export const schoolAdminSchema = z.object({
  firstName: nameSchema,
  lastName: nameSchema,
  email: emailSchema,
  phone: optionalIndianPhoneSchema,
});
export type SchoolAdminInput = z.infer<typeof schoolAdminSchema>;

export const supportSessionSchema = z.object({
  mode: z.enum(["READ_ONLY", "FULL_ACCESS"]),
  reason: z.string().trim().min(5, "Say briefly why you need access").max(300),
});
export type SupportSessionInput = z.infer<typeof supportSessionSchema>;

export const announcementSchema = z.object({
  title: z.string().trim().min(3, "Add a title").max(120),
  body: z.string().trim().min(5, "Add a message").max(2000),
  audience: z.enum(["ADMINS", "ALL_STAFF"]),
  plan: z.enum(["ALL", "BASIC", "STANDARD", "ADVANCED"]),
  /** YYYY-MM-DD: also show as a banner on every page until the end of this day. Empty = notification only. */
  bannerUntil: z
    .string()
    .trim()
    .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Enter a valid date"),
  /** Only these schools (from a bulk selection); empty or missing = every school matching `plan`. */
  schoolIds: z.array(z.string().min(1)).max(500).optional(),
  /** ISO date-time to send it at; empty = now. */
  scheduledFor: z.string().trim().optional(),
});
export type AnnouncementInput = z.infer<typeof announcementSchema>;
