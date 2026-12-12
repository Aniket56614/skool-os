import { z } from "zod";

export const PICKUP_VALIDITY_MINUTES = 15;
export const pickupRequestSchema = z.object({
  studentId: z.string().min(1, "Choose a student."),
  collectorName: z.string().trim().min(2, "Enter the collector's name.").max(100),
  relation: z.string().trim().min(2, "Enter the relationship.").max(60),
  authorisationNote: z.string().trim().max(500).default(""),
});
export const pickupCodeSchema = z.string().trim().regex(/^\d{8}$/, "Enter the 8-digit pickup code.");
export function pickupStatus(pass: { status: string; expiresAt: Date | string }, now = new Date()) {
  return pass.status === "PENDING" && new Date(pass.expiresAt).getTime() <= now.getTime() ? "EXPIRED" : pass.status;
}
