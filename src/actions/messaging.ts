"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { assertAuthenticated, assertPermission } from "@/lib/auth/guard";
import { recordAudit } from "@/lib/audit";
import { DEFAULT_MESSAGE_EVENTS, MESSAGE_EVENT_KEYS, outgoingText } from "@/lib/messaging/events";
import { loadSender, messagingStatus, sendMessage } from "@/lib/messaging/provider";
import { reachableNumber } from "@/lib/notifications";
import type { ActionResult } from "./auth";


/** Sends a sample message to the signed-in user's own mobile, to check it arrives. */
export async function sendTestMessage(channel: "WHATSAPP" | "SMS"): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { phone: true, guardian: { select: { phone: true } }, staff: { select: { phone: true } }, student: { select: { phone: true } }, school: { select: { name: true } } },
  });
  const to = user ? reachableNumber(user) : null;
  if (!to) return { error: "Add your mobile number to your profile (Account Settings) first." };
  const schoolName = user?.school?.name ?? "Skool OS";
  const body = "This is a test message. Families will get updates like this on the events you choose.";
  const sender = await loadSender(session.schoolId);
  const r = await sendMessage({ channel, to, text: outgoingText(schoolName, "Test message", body, channel), template: { schoolName, title: "Test message", body } }, sender);
  const via = sender.own ? " from the school's Twilio account" : "";
  return r.ok ? { success: `Sent to ${to.slice(0, 5)}•••${to.slice(-3)}${via}${messagingStatus(sender).testOnly ? " (logged on the server only: this server is in test mode)" : ""}.` } : { error: `Not sent: ${r.error}` };
}

/** A family member turning WhatsApp/SMS from the school off (or back on) for themselves. */
export async function setMessagingOptOut(optOut: boolean): Promise<ActionResult> {
  const session = await assertAuthenticated();
  const before = await prisma.user.findUnique({ where: { id: session.userId }, select: { id: true, messagingOptOut: true } });
  if (!before) return { error: "Account not found." };
  const after = await prisma.user.update({ where: { id: session.userId }, data: { messagingOptOut: optOut }, select: { id: true, messagingOptOut: true } });
  await recordAudit(session, { action: "UPDATE", entityType: "User", entityId: session.userId, entityLabel: session.name || session.email, before, after, description: optOut ? "Stopped WhatsApp/SMS from school" : "Allowed WhatsApp/SMS from school" });
  revalidatePath("/account");
  return { success: optOut ? "You'll only get updates inside the app." : "You'll get school updates on WhatsApp/SMS again." };
}

async function updateMessaging(change: (current: { whatsappEnabled: boolean; smsEnabled: boolean; events: string[]; dailyLimit: number }) => Partial<{ whatsappEnabled: boolean; smsEnabled: boolean; events: string[]; dailyLimit: number }>) {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." } as const;
  const before = await prisma.schoolMessaging.findUnique({ where: { schoolId: session.schoolId } });
  const current = before ?? { whatsappEnabled: false, smsEnabled: false, events: [...DEFAULT_MESSAGE_EVENTS], dailyLimit: 1000 };
  const data = change(current);
  const after = await prisma.schoolMessaging.upsert({ where: { schoolId: session.schoolId }, create: { schoolId: session.schoolId, ...current, ...data }, update: data });
  await recordAudit(session, { action: before ? "UPDATE" : "CREATE", entityType: "SchoolMessaging", entityId: after.id, entityLabel: "WhatsApp & SMS", before, after });
  revalidatePath("/integrations");
  return { after } as const;
}

/** One switch on the settings page: WhatsApp or SMS on/off. */
export async function setMessagingChannel(channel: "WHATSAPP" | "SMS", on: boolean): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  const status = messagingStatus(await loadSender(session.schoolId));
  const missing = (name: string) => (status.own ? `Add a ${name} sender to the school's Twilio account first.` : `${name} isn't available on this server yet. Connect the school's own Twilio account, or ask Skool OS support.`);
  if (on && channel === "WHATSAPP" && !status.whatsapp) return { error: missing("WhatsApp") };
  if (on && channel === "SMS" && !status.sms) return { error: missing("SMS") };
  const r = await updateMessaging(() => (channel === "WHATSAPP" ? { whatsappEnabled: on } : { smsEnabled: on }));
  if ("error" in r) return { error: r.error };
  const name = channel === "WHATSAPP" ? "WhatsApp" : "SMS";
  return { success: on ? `${name} turned on.` : `${name} turned off.` };
}

/** One switch on the settings page: an event on/off. */
export async function setMessagingEvent(event: string, on: boolean): Promise<ActionResult> {
  if (!(MESSAGE_EVENT_KEYS as string[]).includes(event)) return { error: "Unknown message type." };
  const r = await updateMessaging((c) => ({ events: on ? [...new Set([...c.events, event])] : c.events.filter((e) => e !== event) }));
  if ("error" in r) return { error: r.error };
  return {};
}

export async function setMessagingDailyLimit(limit: number): Promise<ActionResult> {
  if (!Number.isInteger(limit) || limit < 0 || limit > 100_000) return { error: "Enter a whole number from 0 to 100,000." };
  const r = await updateMessaging(() => ({ dailyLimit: limit }));
  if ("error" in r) return { error: r.error };
  return { success: `Daily limit set to ${limit.toLocaleString("en-IN")} messages.` };
}
