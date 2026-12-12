import { z } from "zod";
import {
  nameSchema,
  optionalEmailSchema,
  optionalIndianPhoneSchema,
  indianPhoneSchema,
} from "./common";

export const genderSchema = z.enum(["MALE", "FEMALE", "OTHER"]);
export const studentStatusSchema = z.enum([
  "ACTIVE",
  "INACTIVE",
  "TRANSFERRED",
  "GRADUATED",
  "LEFT",
]);

export const guardianInputSchema = z.object({
  /** Set when editing a guardian already on record, so it (and any login) is kept. */
  guardianId: z.string().optional(),
  firstName: nameSchema,
  lastName: nameSchema,
  relation: z.string().trim().min(1, "e.g. Father, Mother, Guardian").max(50),
  phone: indianPhoneSchema,
  email: optionalEmailSchema,
  occupation: z.string().trim().max(100).optional(),
  isPrimary: z.boolean().default(false),
});
export type GuardianInput = z.infer<typeof guardianInputSchema>;

export const studentSchema = z.object({
  admissionNumber: z.string().trim().min(1, "Required").max(30),
  firstName: nameSchema,
  lastName: nameSchema,
  dob: z.coerce.date(),
  gender: genderSchema,
  classId: z.string().min(1, "Select a class"),
  sectionId: z.string().min(1, "Select a section"),
  rollNumber: z.string().trim().max(20).optional(),
  houseId: z.string().optional(),
  admissionDate: z.coerce.date(),
  status: studentStatusSchema.default("ACTIVE"),
  phone: optionalIndianPhoneSchema,
  email: optionalEmailSchema,
  address: z.string().trim().max(300).optional(),
  bloodGroup: z.string().trim().max(5).optional(),
  emergencyContactName: z.string().trim().max(100).optional(),
  emergencyContactPhone: optionalIndianPhoneSchema,
  guardians: z.array(guardianInputSchema).min(1, "Add at least one parent/guardian"),
});
export type StudentInput = z.infer<typeof studentSchema>;
// react-hook-form needs the pre-parse ("input") shape for useForm's generic
// since dob/admissionDate use z.coerce.date() (input: unknown, output: Date).
export type StudentFormInput = z.input<typeof studentSchema>;

export const studentStatusUpdateSchema = z.object({
  status: studentStatusSchema,
  reason: z.string().trim().max(300).optional(),
});
