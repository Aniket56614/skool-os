import "server-only";

import { appEnvironment } from "@/lib/features";
import { unguardedPrisma } from "@/lib/db";
import { tryDecryptSecret } from "@/lib/auth/secrets";

/**
 * Sends a WhatsApp or SMS message. A school that has connected its own Twilio
 * account (SchoolTwilioAccount) sends through it and only through it; any
 * other school uses the platform's shared account, set by environment:
 *
 *   MESSAGING_PROVIDER=twilio | console
 *   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN
 *   TWILIO_WHATSAPP_FROM       e.g. +14155238886 (the Twilio sandbox) or your approved WhatsApp sender
 *   TWILIO_WHATSAPP_CONTENT_SID  optional: an approved WhatsApp template with variables
 *                                {{1}} school name, {{2}} title, {{3}} message. Needed to message
 *                                parents outside a 24-hour reply window on a production sender.
 *   TWILIO_SMS_FROM            an SMS-capable number or messaging service (DLT-registered for India)
 *
 * "console" (the default everywhere except production) only logs, for school
 * accounts too, so flows can be tried without sending anything or paying for it.
 */
export type Channel = "WHATSAPP" | "SMS";
export type SendResult = { ok: true; id: string } | { ok: false; error: string };
export type OutMessage = { channel: Channel; to: string; text: string; template?: { schoolName: string; title: string; body: string } };

type ProviderName = "twilio" | "console" | "none";
export type TwilioCredentials = { accountSid: string; authToken: string; whatsappFrom: string | null; smsFrom: string | null; contentSid: string | null };

/** Who a school's messages go out through: its own Twilio account, or the platform's. */
export type Sender = { provider: ProviderName; own: boolean; creds: TwilioCredentials | null; error?: string };

function providerName(): ProviderName {
  const p = (process.env.MESSAGING_PROVIDER ?? "").toLowerCase();
  if (p === "twilio") return "twilio";
  if (p === "console") return "console";
  // Outside production nothing is ever really sent unless a provider is named.
  return appEnvironment() === "production" ? "none" : "console";
}

function platformCredentials(): TwilioCredentials | null {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!accountSid || !authToken) return null;
  return {
    accountSid,
    authToken,
    whatsappFrom: process.env.TWILIO_WHATSAPP_FROM || null,
    smsFrom: process.env.TWILIO_SMS_FROM || null,
    contentSid: process.env.TWILIO_WHATSAPP_CONTENT_SID || null,
  };
}

/**
 * The account a school's messages go out through. A connected school account
 * whose token can't be read on this server sends nothing (and says why)
 * rather than falling back to the platform's account.
 */
export async function loadSender(schoolId: string | null): Promise<Sender> {
  const row = schoolId ? await unguardedPrisma.schoolTwilioAccount.findUnique({ where: { schoolId } }) : null;
  const env = providerName();
  if (row) {
    const authToken = tryDecryptSecret(row.authTokenEnc);
    if (!authToken) return { provider: "none", own: true, creds: null, error: "The school's Twilio token can't be read on this server. Re-enter it under Messaging & payments." };
    const creds = { accountSid: row.accountSid, authToken, whatsappFrom: row.whatsappFrom, smsFrom: row.smsFrom, contentSid: row.whatsappContentSid };
    return { provider: env === "console" ? "console" : "twilio", own: true, creds };
  }
  return { provider: env, own: false, creds: env === "twilio" ? platformCredentials() : null };
}

/** What the sender can send right now (shown on the school's settings page). */
export function messagingStatus(sender: Sender): { provider: ProviderName; whatsapp: boolean; sms: boolean; testOnly: boolean; own: boolean } {
  const { provider, own, creds } = sender;
  if (provider === "console") return { provider, whatsapp: own ? !!creds?.whatsappFrom : true, sms: own ? !!creds?.smsFrom : true, testOnly: true, own };
  if (provider === "none") return { provider, whatsapp: false, sms: false, testOnly: false, own };
  return { provider, whatsapp: !!creds?.whatsappFrom, sms: !!creds?.smsFrom, testOnly: false, own };
}

export async function sendMessage(msg: OutMessage, sender: Sender): Promise<SendResult> {
  if (sender.error) return { ok: false, error: sender.error };
  if (sender.provider === "none") return { ok: false, error: "WhatsApp/SMS isn't set up on this server." };
  if (sender.provider === "console") {
    console.info(`[messaging] (console${sender.own ? ", school account" : ""}) ${msg.channel} to ${msg.to}:\n${msg.text}`);
    return { ok: true, id: `console-${Date.now().toString(36)}` };
  }
  return sendViaTwilio(msg, sender.creds);
}

/** Checks a Twilio Account SID and token by reading the account (nothing is sent or charged). */
export async function verifyTwilioCredentials(accountSid: string, authToken: string): Promise<{ ok: true; friendlyName: string } | { ok: false; error: string }> {
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}.json`, {
      headers: { Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}` },
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as { friendly_name?: string; status?: string; message?: string };
    if (!res.ok) return { ok: false, error: res.status === 401 ? "Twilio didn't accept this Account SID and Auth Token." : (json.message ?? `HTTP ${res.status}`).slice(0, 300) };
    if (json.status && json.status !== "active") return { ok: false, error: `This Twilio account is ${json.status}.` };
    return { ok: true, friendlyName: json.friendly_name ?? accountSid };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message.slice(0, 300) : "Couldn't reach Twilio." };
  }
}

async function sendViaTwilio(msg: OutMessage, creds: TwilioCredentials | null): Promise<SendResult> {
  const from = msg.channel === "WHATSAPP" ? creds?.whatsappFrom : creds?.smsFrom;
  if (!creds || !from) return { ok: false, error: `${msg.channel === "WHATSAPP" ? "WhatsApp" : "SMS"} isn't set up on this account.` };
  const { accountSid: sid, authToken: token } = creds;

  const form = new URLSearchParams();
  if (msg.channel === "WHATSAPP") {
    form.set("To", `whatsapp:${msg.to}`);
    form.set("From", from.startsWith("whatsapp:") ? from : `whatsapp:${from}`);
    const contentSid = creds.contentSid;
    if (contentSid && msg.template) {
      form.set("ContentSid", contentSid);
      form.set("ContentVariables", JSON.stringify({ 1: msg.template.schoolName, 2: msg.template.title, 3: msg.template.body.slice(0, 900) }));
    } else {
      form.set("Body", msg.text);
    }
  } else {
    form.set("To", msg.to);
    // A Messaging Service SID (MG…) is passed differently from a plain number.
    form.set(from.startsWith("MG") ? "MessagingServiceSid" : "From", from);
    form.set("Body", msg.text);
  }

  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: "POST",
      headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as { sid?: string; message?: string; code?: number };
    if (!res.ok || !json.sid) return { ok: false, error: (json.message ?? `HTTP ${res.status}`).slice(0, 300) };
    return { ok: true, id: json.sid };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message.slice(0, 300) : "Network error" };
  }
}
