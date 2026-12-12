"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { recordAudit } from "@/lib/audit";
import { clientIp, consumeRateLimit } from "@/lib/rate-limit";
import { provisionSchool } from "@/lib/school-provisioning";
import { emailSchema, indianPhoneSchema, nameSchema } from "@/lib/validations/common";
import { notifySuperAdmins } from "@/lib/platform-notify";

type Result = { error?: string; success?: string };

// ---------------------------------------------------------------------------
// Public: request a trial
// ---------------------------------------------------------------------------

const requestSchema = z.object({
  schoolName: z.string().trim().min(3, "Enter the school's name").max(150),
  contactName: z.string().trim().min(2, "Enter your name").max(120),
  email: emailSchema,
  phone: indianPhoneSchema,
  city: z.string().trim().max(100).optional(),
  state: z.string().trim().max(100).optional(),
  studentCount: z.number().int().min(1).max(100_000).nullable(),
  message: z.string().trim().max(1000).optional(),
  /** Left empty by people; bots fill every field. */
  website: z.string().max(0).optional(),
  /** "demo" when sent from Book a demo; stored as a note at the start of the message. */
  kind: z.enum(["trial", "demo"]).default("trial"),
});
export type TrialRequestInput = z.input<typeof requestSchema>;

/** Anyone can ask for a trial or a demo; a Super Admin approves it into a school. Throttled per IP. */
export async function submitTrialRequest(input: TrialRequestInput): Promise<Result> {
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) {
    // A filled honeypot gets the same answer as a real request, so bots learn nothing.
    if (parsed.error.issues.some((i) => i.path[0] === "website")) return { success: successMessage(input.kind === "demo" ? "demo" : "trial") };
    return { error: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  }
  const limit = await consumeRateLimit(`trial:ip:${await clientIp()}`, 5, 60 * 60);
  if (!limit.ok) return { error: "Too many requests from here. Please try again in an hour." };

  const d = parsed.data;
  const isDemo = d.kind === "demo";
  // Demo requests share the table with trials; the leading note is how the platform team tells them apart.
  const message = isDemo ? `Demo request${d.message ? `: ${d.message}` : ""}`.slice(0, 1000) : d.message || null;
  const duplicate = await prisma.trialRequest.findFirst({ where: { email: d.email, status: "PENDING" }, select: { id: true } });
  if (!duplicate) {
    await prisma.trialRequest.create({
      data: {
        schoolName: d.schoolName,
        contactName: d.contactName,
        email: d.email,
        phone: d.phone,
        city: d.city || null,
        state: d.state || null,
        studentCount: d.studentCount,
        message,
      },
    });
    await notifySuperAdmins({
      kind: "trial-request",
      title: isDemo ? `${d.schoolName} wants a demo` : `${d.schoolName} wants a free trial`,
      body: [d.contactName, [d.city, d.state].filter(Boolean).join(", "), d.studentCount ? `about ${d.studentCount} students` : null].filter(Boolean).join(" · "),
      href: "/platform/requests",
      permission: "platform.editSchools",
    });
  }
  revalidatePath("/platform/requests");
  return { success: successMessage(d.kind) };
}

function successMessage(kind: "trial" | "demo"): string {
  return kind === "demo" ? "Thanks! We'll be in touch within one working day to set a time for your demo." : "Thanks! We'll be in touch within one working day.";
}

// ---------------------------------------------------------------------------
// Platform: approve or reject
// ---------------------------------------------------------------------------

const approveSchema = z.object({
  schoolName: z.string().trim().min(3).max(150),
  adminFirstName: nameSchema,
  adminLastName: nameSchema,
  plan: z.enum(["BASIC", "STANDARD", "ADVANCED"]),
  trialDays: z.number().int().min(1, "At least 1 day").max(90, "90 days at most"),
});
export type ApproveTrialInput = z.infer<typeof approveSchema>;
export type ApproveTrialResult = Result & { schoolId?: string; adminEmail?: string; tempPassword?: string; emailSent?: boolean };

/** Creates the school on a trial plan with the requester as its School Admin, and emails them their sign-in. */
export async function approveTrialRequest(id: string, input: ApproveTrialInput): Promise<ApproveTrialResult> {
  const session = await assertPermission("platform.editSchools");
  const parsed = approveSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const request = await prisma.trialRequest.findUnique({ where: { id } });
  if (!request) return { error: "Request not found." };
  if (request.status !== "PENDING") return { error: "This request has already been decided." };

  const result = await provisionSchool(session, {
    schoolName: parsed.data.schoolName,
    city: request.city,
    state: request.state,
    phone: request.phone,
    email: request.email,
    adminFirstName: parsed.data.adminFirstName,
    adminLastName: parsed.data.adminLastName,
    adminEmail: request.email,
    adminPhone: request.phone,
    plan: parsed.data.plan,
    trialDays: parsed.data.trialDays,
  });
  if ("error" in result) return result;

  const updated = await prisma.trialRequest.update({
    where: { id },
    data: { status: "APPROVED", decidedByName: session.name || session.email, decidedAt: new Date(), schoolId: result.schoolId },
  });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "TrialRequest",
    entityId: id,
    entityLabel: request.schoolName,
    before: request,
    after: updated,
    description: "Trial request approved",
    schoolId: result.schoolId,
  });
  revalidatePath("/platform/requests");
  revalidatePath("/platform/schools");
  return {
    success: `${result.schoolName} is set up on a ${parsed.data.trialDays}-day trial.`,
    schoolId: result.schoolId,
    adminEmail: result.adminEmail,
    tempPassword: result.tempPassword,
    emailSent: result.emailSent,
  };
}

export async function rejectTrialRequest(id: string, note: string): Promise<Result> {
  const session = await assertPermission("platform.editSchools");
  const request = await prisma.trialRequest.findUnique({ where: { id } });
  if (!request) return { error: "Request not found." };
  if (request.status !== "PENDING") return { error: "This request has already been decided." };
  const updated = await prisma.trialRequest.update({
    where: { id },
    data: { status: "REJECTED", decidedByName: session.name || session.email, decidedAt: new Date(), decisionNote: note.trim().slice(0, 300) || null },
  });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "TrialRequest",
    entityId: id,
    entityLabel: request.schoolName,
    before: request,
    after: updated,
    description: "Trial request rejected",
    schoolId: null,
  });
  revalidatePath("/platform/requests");
  return { success: "Request rejected." };
}
