import { z } from "zod";
import { indianPhoneSchema, optionalEmailSchema } from "./common";

// Forms post plain strings, so dates are validated as text and converted in the action.
const optionalText = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters`).optional();
/** A required text field; an untouched form field arrives as undefined, so that gets the same friendly message. */
const required = (message: string, max = 100) => z.string({ message }).trim().min(1, message).max(max, `Keep this under ${max} characters`);
const isoDate = (message: string) => z.string({ message }).trim().regex(/^\d{4}-\d{2}-\d{2}$/, message);
const optionalDate = z
  .string()
  .trim()
  .optional()
  .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Enter a valid date");

export const enquirySourceSchema = z.enum(["WALK_IN", "PHONE", "WEBSITE", "REFERRAL", "SOCIAL_MEDIA", "NEWSPAPER", "OTHER"]);
/** Stages staff can move an enquiry to by hand. ADMITTED is only reached through "Admit", which creates the student. */
export const manualStageSchema = z.enum(["NEW", "CONTACTED", "VISITED", "APPLIED", "OFFERED", "LOST"]);

export const enquirySchema = z.object({
  studentFirstName: required("Enter the child's first name"),
  studentLastName: z.string().trim().max(100).optional(),
  dob: optionalDate,
  gender: z.enum(["MALE", "FEMALE", "OTHER", ""]).optional(),
  classId: z.string().trim().optional(),
  previousSchool: optionalText(150),
  guardianName: required("Enter the parent's name"),
  guardianRelation: optionalText(50),
  guardianPhone: z.preprocess((v) => v ?? "", indianPhoneSchema),
  guardianEmail: optionalEmailSchema,
  address: optionalText(300),
  source: enquirySourceSchema,
  followUpOn: optionalDate,
  notes: optionalText(1000),
});

export const stageSchema = z
  .object({
    stage: manualStageSchema,
    followUpOn: optionalDate,
    lostReason: optionalText(300),
  })
  .refine((v) => v.stage !== "LOST" || !!v.lostReason?.trim(), { message: "Say why the family didn't join", path: ["lostReason"] });

export const noteSchema = z.object({
  body: required("Write what happened", 1000),
  followUpOn: optionalDate,
});

export const admitSchema = z.object({
  admissionNumber: required("Enter the admission number", 30),
  sectionId: required("Pick the class and section"),
  admissionDate: isoDate("Enter the admission date"),
  dob: isoDate("Enter the child's date of birth"),
  gender: z.enum(["MALE", "FEMALE", "OTHER"], { message: "Pick the child's gender" }),
  rollNumber: optionalText(20),
});

export type FormValues = Record<string, string>;
