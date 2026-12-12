import { z } from "zod";

const INDIAN_PHONE = /^(?:\+91[\s-]?|0)?[6-9]\d{9}$/;
const INDIAN_PHONE_MESSAGE = "Enter a valid 10-digit Indian mobile number";

/** The 10-digit number without any +91/0 prefix or spaces (what the phone field shows). */
export function localIndianPhone(value: string): string {
  return value.replace(/\D/g, "").slice(-10);
}

/** "+91 XXXXXXXXXX" for plain-text places (print, PDFs); anything that isn't an Indian number is shown as stored. */
export function formatIndianPhone(value: string): string {
  return INDIAN_PHONE.test(value.trim()) ? `+91 ${localIndianPhone(value)}` : value;
}

/** Every phone number is stored as "+91" followed by the 10-digit number. */
export function normalizeIndianPhone(value: string): string {
  return `+91${localIndianPhone(value)}`;
}

/**
 * Indian mobile numbers: optional +91/0 prefix, then a 10-digit number
 * starting 6-9. Parses to "+91XXXXXXXXXX". `.overwrite()` (not `.transform()`)
 * keeps the input/output types identical, so react-hook-form typing holds.
 */
export const indianPhoneSchema = z.string().trim().regex(INDIAN_PHONE, INDIAN_PHONE_MESSAGE).overwrite(normalizeIndianPhone);

// Note: deliberately using .refine() rather than .optional().transform() here.
// Wrapping an optional field in a separately-named schema with a transform
// causes zod to lose the "optional key" flag when that schema is reused as
// an object field elsewhere, which breaks react-hook-form's zodResolver
// typing (the field becomes a required key of type `T | undefined` instead
// of an optional key). Plain `.optional()` + `.refine()` keeps the key truly
// optional. Blank strings are treated as "no value" downstream by the
// server actions (`data.phone || null`), so no transform is needed here.
export const optionalIndianPhoneSchema = z
  .string()
  .trim()
  .refine((v) => !v || INDIAN_PHONE.test(v), INDIAN_PHONE_MESSAGE)
  .overwrite((v) => (v ? normalizeIndianPhone(v) : v))
  .optional();

export const pincodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "Enter a valid 6-digit PIN code");

export const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address");

export const optionalEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .optional()
  .refine((v) => !v || z.string().email().safeParse(v).success, "Enter a valid email address");

export const nameSchema = z
  .string()
  .trim()
  .min(1, "This field is required")
  .max(100, "Must be 100 characters or fewer");
