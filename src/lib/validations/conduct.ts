import { z } from "zod";

const optionalText = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters`).optional();

export const conductSchema = z.object({
  studentId: z.string().trim().optional(),
  admissionNumber: z.string().trim().optional(),
  kind: z.enum(["CONCERN", "MERIT"], { message: "Pick concern or merit" }),
  category: z.string({ message: "Pick a category" }).trim().min(1, "Pick a category"),
  severity: z.enum(["LOW", "MEDIUM", "HIGH"]).optional(),
  occurredOn: z.string({ message: "Enter the date" }).trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date"),
  title: z.string({ message: "Say what happened in a few words" }).trim().min(1, "Say what happened in a few words").max(140, "Keep the summary under 140 characters"),
  description: optionalText(3000),
  actionTaken: optionalText(1000),
  followUpOn: z.string().trim().optional(),
  confidential: z.enum(["true", "false"]).optional(),
  shareWithParent: z.enum(["true", "false"]).optional(),
});

export const resolveConductSchema = z.object({
  resolutionNote: z.string({ message: "Say how it was resolved" }).trim().min(1, "Say how it was resolved").max(1000),
});
