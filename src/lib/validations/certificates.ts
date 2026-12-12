import { z } from "zod";

// Forms post plain strings, so dates are validated as text and converted in the action.
const optionalText = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters`).optional();
/** A required text field; an untouched form field arrives as undefined, so that gets the same friendly message. */
const required = (message: string, max: number) => z.string({ message }).trim().min(1, message).max(max, `Keep this under ${max} characters`);
const isoDate = (message: string) => z.string({ message }).trim().regex(/^\d{4}-\d{2}-\d{2}$/, message);

export const CONDUCT_OPTIONS = ["Excellent", "Very good", "Good", "Satisfactory"] as const;

const base = {
  admissionNumber: required("Enter the student's admission number", 30),
  issuedOn: isoDate("Enter the date of issue"),
  remarks: optionalText(300),
};

export const bonafideSchema = z.object({
  ...base,
  purpose: required("Say what the certificate is for, e.g. passport, bank account", 150),
});

export const characterSchema = z.object({
  ...base,
  conduct: z.enum(CONDUCT_OPTIONS, { message: "Pick the student's conduct" }),
});

export const transferSchema = z.object({
  ...base,
  leavingDate: isoDate("Enter the date the student left"),
  reason: required("Enter the reason for leaving", 200),
  conduct: z.enum(CONDUCT_OPTIONS, { message: "Pick the student's conduct" }),
  promotion: z.enum(["PROMOTED", "NOT_PROMOTED", "NOT_APPLICABLE"], { message: "Say whether the student qualified for promotion" }),
  feesPaidUpTo: optionalText(40),
  /** "true" also marks the student as Transferred. */
  markTransferred: z.enum(["true", "false"]).default("true"),
});

export const cancelCertificateSchema = z.object({
  reason: required("Say why it is being cancelled", 200),
});

export type FormValues = Record<string, string>;
