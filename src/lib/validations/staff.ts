import { z } from "zod";
import { emailSchema, indianPhoneSchema, nameSchema } from "./common";
import { genderSchema } from "./student";

export const employmentStatusSchema = z.enum(["ACTIVE", "RESIGNED", "TERMINATED"]);

const roleValues = [
  "SCHOOL_ADMIN",
  "PRINCIPAL",
  "VICE_PRINCIPAL",
  "ACADEMIC_COORDINATOR",
  "HR_ADMIN",
  "ACCOUNTANT",
  "TEACHER",
  "TRANSPORT_MANAGER",
  "DRIVER",
  "LIBRARIAN",
  "LAB_ASSISTANT",
] as const;
export const staffRoleSchema = z.enum(roleValues);

export const staffSchema = z.object({
  employeeId: z.string().trim().min(1, "Required").max(30),
  firstName: nameSchema,
  lastName: nameSchema,
  email: emailSchema,
  phone: indianPhoneSchema,
  role: staffRoleSchema,
  designation: z.string().trim().min(1, "Required").max(100),
  departmentId: z.string().optional(),
  gender: genderSchema.optional(),
  dob: z.coerce.date().optional(),
  joiningDate: z.coerce.date(),
  address: z.string().trim().max(300).optional(),
  subjectIds: z.array(z.string()).default([]),
});
export type StaffInput = z.infer<typeof staffSchema>;
export type StaffFormInput = z.input<typeof staffSchema>;

export const staffStatusUpdateSchema = z.object({
  employmentStatus: employmentStatusSchema,
  reason: z.string().trim().max(300).optional(),
});

export const staffEditSchema = staffSchema.omit({ email: true }).extend({
  employmentStatus: employmentStatusSchema,
});
export type StaffEditInput = z.infer<typeof staffEditSchema>;
export type StaffEditFormInput = z.input<typeof staffEditSchema>;
