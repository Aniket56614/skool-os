"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { recordAudit } from "@/lib/audit";
import { encryptSecret } from "@/lib/auth/secrets";
import { loadSchoolMailbox, paragraph, renderEmail, sendEmail, verifySchoolMailbox } from "@/lib/email";
import { verifyTwilioCredentials } from "@/lib/messaging/provider";
import type { ActionResult } from "./auth";

/**
 * The school's own sending accounts: its mailbox for email and its Twilio
 * account for WhatsApp/SMS. Once connected, everything the school sends goes
 * out through them only. Secrets are encrypted and never written to the audit
 * log or sent back to the browser.
 */

type FormValues = Record<string, string>;

const emailSchema = z.object({
  host: z.string().trim().min(3, "Enter the mail server (SMTP host).").max(200),
  port: z.coerce.number().int().min(1).max(65535, "Enter a valid port."),
  secure: z.enum(["true", "false"]),
  username: z.string().trim().min(3, "Enter the email account's username.").max(200),
  password: z.string().max(500).optional().default(""),
  fromEmail: z.union([z.literal(""), z.string().trim().email("Enter a valid From address.")]).optional().default(""),
  fromName: z.string().trim().min(2, "Enter the name parents will see, e.g. the school's name.").max(100),
});

const safeMailbox = (m: { host: string; port: number; secure: boolean; username: string; fromEmail: string | null; fromName: string } | null) =>
  m ? { host: m.host, port: m.port, secure: m.secure, username: m.username, fromEmail: m.fromEmail, fromName: m.fromName } : null;

/** Connects (or updates) the school's mailbox, after logging in to it to check the details work. */
export async function saveEmailAccount(values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = emailSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const existing = await prisma.schoolEmailAccount.findUnique({ where: { schoolId: session.schoolId } });
  const serverChanged = !existing || existing.host !== d.host || existing.port !== d.port || existing.secure !== (d.secure === "true") || existing.username !== d.username;
  if (serverChanged && !d.password) return { error: "Enter the password (or app password) for this account." };

  // Check the login with the password being saved, or the stored one when only the From details change.
  let password = d.password;
  if (!password) {
    const current = await loadSchoolMailbox(session.schoolId).catch(() => null);
    if (!current) return { error: "Enter the password again: the saved one can't be read on this server." };
    password = current.password;
  }
  const box = { host: d.host, port: d.port, secure: d.secure === "true", username: d.username, password, fromEmail: d.fromEmail || null, fromName: d.fromName };
  const check = await verifySchoolMailbox(box);
  if (!check.ok) return { error: `The mail server didn't accept these details: ${check.error}` };

  const data = { host: box.host, port: box.port, secure: box.secure, username: box.username, fromEmail: box.fromEmail, fromName: box.fromName, ...(d.password ? { passwordEnc: encryptSecret(d.password) } : {}) };
  const saved = existing
    ? await prisma.schoolEmailAccount.update({ where: { id: existing.id }, data })
    : await prisma.schoolEmailAccount.create({ data: { ...data, schoolId: session.schoolId, passwordEnc: encryptSecret(d.password) } });
  await recordAudit(session, {
    action: existing ? "UPDATE" : "CREATE",
    entityType: "SchoolEmailAccount",
    entityId: saved.id,
    entityLabel: "School email account",
    before: safeMailbox(existing),
    after: safeMailbox(saved),
    description: d.password ? "Password updated" : null,
  });
  revalidatePath("/integrations");
  return { success: `Connected. School emails now go from ${box.fromEmail || box.username}.` };
}

/** Removes the school's mailbox; school emails then go from Skool OS's account again. */
export async function removeEmailAccount(): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const existing = await prisma.schoolEmailAccount.findUnique({ where: { schoolId: session.schoolId } });
  if (!existing) return { error: "No email account is connected." };
  await prisma.schoolEmailAccount.delete({ where: { id: existing.id } });
  await recordAudit(session, { action: "DELETE", entityType: "SchoolEmailAccount", entityId: existing.id, entityLabel: "School email account", before: safeMailbox(existing), description: "Disconnected; password deleted" });
  revalidatePath("/integrations");
  return { success: "Disconnected. School emails go from Skool OS's account until you connect one again." };
}

/** Sends a test email from the school's mailbox to the signed-in admin. */
export async function sendTestEmail(): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const account = await prisma.schoolEmailAccount.findUnique({ where: { schoolId: session.schoolId }, select: { id: true } });
  if (!account) return { error: "Connect the school's email account first." };
  const school = await prisma.school.findUnique({ where: { id: session.schoolId }, select: { name: true } });
  const schoolName = school?.name ?? "Your school";
  const text = "This is a test email. Logins, password resets and the daily summary from your school will arrive like this.";
  try {
    await sendEmail(
      {
        to: session.email,
        subject: `Test email from ${schoolName}`,
        text,
        html: renderEmail({ preheader: "Your school's email account is working.", eyebrow: schoolName, heading: "Your email account works", content: [paragraph(text)] }),
      },
      { kind: "test-email", userId: session.userId, schoolId: session.schoolId, from: "school" }
    );
  } catch (err) {
    return { error: `Not sent: ${err instanceof Error ? err.message.slice(0, 300) : "unknown error"}` };
  }
  return { success: `Test email sent to ${session.email}.` };
}

const twilioSchema = z.object({
  accountSid: z.string().trim().regex(/^AC[0-9a-fA-F]{32}$/, "The Account SID starts with AC and is 34 characters long."),
  authToken: z.string().trim().max(200).optional().default(""),
  whatsappFrom: z.union([z.literal(""), z.string().trim().regex(/^(whatsapp:)?\+\d{8,15}$/, "Enter the WhatsApp sender as +countrycode number, e.g. +919876543210.")]).optional().default(""),
  smsFrom: z.union([z.literal(""), z.string().trim().regex(/^(\+\d{8,15}|MG[0-9a-fA-F]{32})$/, "Enter the SMS number (+countrycode number) or a Messaging Service SID (MG…).")]).optional().default(""),
  whatsappContentSid: z.union([z.literal(""), z.string().trim().regex(/^HX[0-9a-fA-F]{32}$/, "A WhatsApp template SID starts with HX.")]).optional().default(""),
});

const safeTwilio = (t: { accountSid: string; whatsappFrom: string | null; smsFrom: string | null; whatsappContentSid: string | null } | null) =>
  t ? { accountSid: t.accountSid, whatsappFrom: t.whatsappFrom, smsFrom: t.smsFrom, whatsappContentSid: t.whatsappContentSid } : null;

/** Connects (or updates) the school's Twilio account, after checking the keys with Twilio. */
export async function saveTwilioAccount(values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = twilioSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  if (!d.whatsappFrom && !d.smsFrom) return { error: "Add a WhatsApp sender, an SMS number, or both." };
  const existing = await prisma.schoolTwilioAccount.findUnique({ where: { schoolId: session.schoolId } });
  if ((!existing || existing.accountSid !== d.accountSid) && !d.authToken) return { error: "Enter the Auth Token for this account." };
  if (d.authToken) {
    const ok = await verifyTwilioCredentials(d.accountSid, d.authToken);
    if (!ok.ok) return { error: ok.error };
  }

  const data = {
    accountSid: d.accountSid,
    whatsappFrom: d.whatsappFrom ? d.whatsappFrom.replace(/^whatsapp:/, "") : null,
    smsFrom: d.smsFrom || null,
    whatsappContentSid: d.whatsappContentSid || null,
    ...(d.authToken ? { authTokenEnc: encryptSecret(d.authToken) } : {}),
  };
  const saved = existing
    ? await prisma.schoolTwilioAccount.update({ where: { id: existing.id }, data })
    : await prisma.schoolTwilioAccount.create({ data: { ...data, schoolId: session.schoolId, authTokenEnc: encryptSecret(d.authToken) } });
  // A channel this account can't send on is switched off, so nothing slips out another way.
  await prisma.schoolMessaging.updateMany({
    where: { schoolId: session.schoolId },
    data: { ...(saved.whatsappFrom ? {} : { whatsappEnabled: false }), ...(saved.smsFrom ? {} : { smsEnabled: false }) },
  });
  await recordAudit(session, {
    action: existing ? "UPDATE" : "CREATE",
    entityType: "SchoolTwilioAccount",
    entityId: saved.id,
    entityLabel: "School Twilio account",
    before: safeTwilio(existing),
    after: safeTwilio(saved),
    description: d.authToken ? "Auth token updated" : null,
  });
  revalidatePath("/integrations");
  return { success: "Connected. WhatsApp and SMS now go from the school's own Twilio account." };
}

/**
 * Removes the school's Twilio account and switches WhatsApp/SMS off, so the
 * school's messages don't silently move onto the platform's account.
 */
export async function removeTwilioAccount(): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const existing = await prisma.schoolTwilioAccount.findUnique({ where: { schoolId: session.schoolId } });
  if (!existing) return { error: "No Twilio account is connected." };
  await prisma.schoolTwilioAccount.delete({ where: { id: existing.id } });
  await prisma.schoolMessaging.updateMany({ where: { schoolId: session.schoolId }, data: { whatsappEnabled: false, smsEnabled: false } });
  await recordAudit(session, { action: "DELETE", entityType: "SchoolTwilioAccount", entityId: existing.id, entityLabel: "School Twilio account", before: safeTwilio(existing), description: "Disconnected; token deleted, WhatsApp and SMS switched off" });
  revalidatePath("/integrations");
  return { success: "Disconnected. WhatsApp and SMS are off until you turn them on again." };
}
