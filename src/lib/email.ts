import "server-only";

import { randomUUID } from "node:crypto";
import nodemailer, { type Transporter } from "nodemailer";
import { appEnvironment } from "@/lib/features";
import { unguardedPrisma } from "@/lib/db";
import { appUrl } from "@/lib/app-url";
import { tryDecryptSecret } from "@/lib/auth/secrets";

export type Email = {
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments?: { filename: string; content: Buffer; contentType: string }[];
};

/**
 * What an email is for, recorded in the delivery log (EmailLog). `kind` decides
 * whether the platform status page can re-send it (see `RESENDABLE_KINDS`).
 *
 * `from` says whose account sends it. "school": the school is writing to its
 * own people (logins, password resets, the daily summary), so it goes through
 * the school's own mailbox when it has connected one, and only through that.
 * "platform" (the default): Skool OS / a Super Admin is writing, from the
 * platform's account.
 */
export type EmailMeta = { kind: string; userId?: string | null; schoolId?: string | null; from?: "school" | "platform" };

/** Email kinds the platform status page can send again (with fresh content). */
export const RESENDABLE_KINDS = new Set(["school-welcome", "admin-password-reset", "renewal-reminder", "platform-invite"]);

async function logEmail(email: Email, meta: EmailMeta | undefined, via: "school" | "platform", error: unknown) {
  try {
    await unguardedPrisma.emailLog.create({
      data: {
        to: email.to,
        subject: email.subject,
        kind: meta?.kind ?? "other",
        status: error ? "FAILED" : "SENT",
        error: error ? (error instanceof Error ? error.message : String(error)).slice(0, 500) : null,
        userId: meta?.userId ?? null,
        schoolId: meta?.schoolId ?? null,
        via,
      },
    });
  } catch (err) {
    console.error("[email] could not record delivery", err);
  }
}

/** A school's own mailbox, decrypted. */
export type SchoolMailbox = { host: string; port: number; secure: boolean; username: string; password: string; fromEmail: string | null; fromName: string };

/**
 * The school's connected mailbox. `null`: none connected (the platform account
 * sends). Throws when one is connected but its password can't be read on this
 * server (saved under a different AUTH_SECRET): the school must re-enter it,
 * and the email must not slip out from the platform's account instead.
 */
export async function loadSchoolMailbox(schoolId: string): Promise<(SchoolMailbox & { version: number }) | null> {
  const row = await unguardedPrisma.schoolEmailAccount.findUnique({ where: { schoolId } });
  if (!row) return null;
  const password = tryDecryptSecret(row.passwordEnc);
  if (!password) throw new Error("The school's email account password can't be read on this server. Re-enter it under Messaging & payments, Email.");
  return { host: row.host, port: row.port, secure: row.secure, username: row.username, password, fromEmail: row.fromEmail, fromName: row.fromName, version: row.updatedAt.getTime() };
}

function createSmtpTransport(box: SchoolMailbox): Transporter {
  return nodemailer.createTransport({
    host: box.host,
    port: box.port,
    secure: box.secure,
    requireTLS: !box.secure,
    auth: { user: box.username, pass: box.password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
}

/** Logs in to a mailbox without sending anything, so wrong details are caught when they're saved. */
export async function verifySchoolMailbox(box: SchoolMailbox): Promise<{ ok: true } | { ok: false; error: string }> {
  const t = createSmtpTransport(box);
  try {
    await t.verify();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message.slice(0, 300) : "Couldn't reach the mail server." };
  } finally {
    t.close();
  }
}

let transporter: Transporter | null = null;
/** One pooled connection per school mailbox, replaced when its settings change. */
const schoolTransporters = new Map<string, { version: number; transporter: Transporter }>();

/**
 * Sends a transactional email. School emails (meta.from "school") go through
 * the school's own mailbox when it has connected one; everything else goes
 * over the platform's Gmail SMTP, authenticated with a Google App Password
 * (Google Account → Security → 2-Step Verification → App passwords).
 *
 * Without EMAIL_USER / EMAIL_APP_PASSWORD, development prints the email to
 * the server log so flows stay testable locally; staging/production throw
 * instead, because a silently dropped email (e.g. a password reset) is worse
 * than a loud failure.
 */
export async function sendEmail(email: Email, meta?: EmailMeta): Promise<void> {
  let via: "school" | "platform" = "platform";
  try {
    const box = meta?.from === "school" && meta.schoolId ? await loadSchoolMailbox(meta.schoolId) : null;
    if (box) {
      via = "school";
      await deliverFromSchool(meta!.schoolId!, box, email);
    } else {
      await deliver(email);
    }
  } catch (error) {
    await logEmail(email, meta, via, error);
    throw error;
  }
  await logEmail(email, meta, via, null);
}

async function deliverFromSchool(schoolId: string, box: SchoolMailbox & { version: number }, email: Email): Promise<void> {
  let cached = schoolTransporters.get(schoolId);
  if (!cached || cached.version !== box.version) {
    cached?.transporter.close();
    cached = { version: box.version, transporter: createSmtpTransport(box) };
    schoolTransporters.set(schoolId, cached);
  }
  await cached.transporter.sendMail({
    from: { name: box.fromName, address: box.fromEmail || box.username },
    ...email,
    headers: { "X-Entity-Ref-ID": randomUUID() },
  });
}

async function deliver(email: Email): Promise<void> {
  const user = process.env.EMAIL_USER?.trim();
  const pass = process.env.EMAIL_APP_PASSWORD?.replace(/\s+/g, "");

  if (!user || !pass) {
    if (appEnvironment() === "development") {
      console.log(`[email] to=${email.to} subject="${email.subject}"\n${email.text}`);
      return;
    }
    throw new Error("Email is not configured: set EMAIL_USER and EMAIL_APP_PASSWORD.");
  }

  transporter ??= nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });

  // Gmail only sends as the authenticated account (or its verified aliases).
  await transporter.sendMail({
    from: process.env.EMAIL_FROM?.trim() || `Skool OS <${user}>`,
    ...email,
    // A unique id stops Gmail threading same-subject emails (e.g. two password resets)
    // and collapsing the newest one's link behind "…" as repeated content.
    headers: { "X-Entity-Ref-ID": randomUUID() },
  });
}

// ---------------------------------------------------------------------------
// Shared layout
// ---------------------------------------------------------------------------

/** Markup that is already safe to embed; anything else interpolated into `html` is escaped. */
class SafeHtml {
  constructor(readonly value: string) {}
  toString() {
    return this.value;
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

type HtmlValue = SafeHtml | string | number | null | undefined | false | HtmlValue[];

function toHtml(value: HtmlValue): string {
  if (value === null || value === undefined || value === false) return "";
  if (Array.isArray(value)) return value.map(toHtml).join("");
  if (value instanceof SafeHtml) return value.value;
  return escapeHtml(String(value));
}

/** Tagged template that escapes every interpolated value except nested `html` fragments. */
function html(strings: TemplateStringsArray, ...values: HtmlValue[]): SafeHtml {
  return new SafeHtml(strings.reduce((out, s, i) => out + s + (i < values.length ? toHtml(values[i]) : ""), ""));
}

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace";
const C = {
  page: "#f1f5f9",
  card: "#ffffff",
  border: "#e2e8f0",
  ink: "#0f172a",
  body: "#334155",
  muted: "#64748b",
  accent: "#0ea5e9",
  accentInk: "#0369a1",
  tint: "#f0f9ff",
};

/** A body paragraph. */
export function paragraph(content: HtmlValue): SafeHtml {
  return html`<p style="margin:0 0 16px;font-size:15px;line-height:24px;color:${C.body}">${content}</p>`;
}

/** Small grey text, for "if you didn't ask for this…" notes. */
function note(content: HtmlValue): SafeHtml {
  return html`<p style="margin:0 0 12px;font-size:13px;line-height:20px;color:${C.muted}">${content}</p>`;
}

function strong(content: HtmlValue): SafeHtml {
  return html`<strong style="color:${C.ink};font-weight:600">${content}</strong>`;
}

/** A tinted box of label/value rows, e.g. sign-in details or invoice totals. */
function detailsCard(rows: { label: string; value: string; mono?: boolean; emphasis?: boolean }[]): SafeHtml {
  const body = rows.map(
    (r, i) => html`<tr>
<td style="padding:${i ? "10px" : "0"} 0 0;font-size:13px;line-height:20px;color:${C.muted};white-space:nowrap;vertical-align:top;width:1%">${r.label}</td>
<td style="padding:${i ? "10px" : "0"} 0 0 20px;font-size:${r.emphasis ? "17px" : "15px"};line-height:20px;color:${C.ink};font-weight:600;word-break:break-all;${r.mono ? `font-family:${MONO};letter-spacing:.5px` : ""}">${r.value}</td>
</tr>`
  );
  return html`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;background:${C.tint};border:1px solid #bae6fd;border-radius:10px">
<tr><td style="padding:16px 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${body}</table></td></tr>
</table>`;
}

/** A list of linked rows, each with an optional count badge. */
function linkList(items: { label: string; url: string; count?: number }[]): SafeHtml {
  const rows = items.map(
    (item, i) => html`<tr><td style="padding:12px 0;${i ? `border-top:1px solid ${C.border};` : ""}font-size:15px;line-height:22px">
${item.count !== undefined ? html`<span style="display:inline-block;min-width:22px;padding:1px 8px;margin-right:10px;border-radius:999px;background:${C.tint};color:${C.accentInk};font-weight:700;font-size:13px;text-align:center">${item.count}</span>` : ""}<a href="${item.url}" style="color:${C.ink};text-decoration:none;font-weight:500">${item.label}</a>
<a href="${item.url}" style="color:${C.accentInk};text-decoration:none;float:right">&rarr;</a>
</td></tr>`
  );
  return html`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border-top:1px solid ${C.border};border-bottom:1px solid ${C.border}">${rows}</table>`;
}

/** A headed group of bullet lines, e.g. one part of the daily summary. */
export function section(heading: string, lines: string[]): SafeHtml {
  return html`<h2 style="margin:24px 0 8px;font-size:12px;line-height:16px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${C.accentInk}">${heading}</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${lines.map(
    (l) => html`<tr><td style="width:14px;vertical-align:top;padding:4px 0;color:${C.accent};font-size:15px;line-height:22px">&bull;</td><td style="padding:4px 0;font-size:15px;line-height:22px;color:${C.body}">${l}</td></tr>`
  )}</table>`;
}

type Layout = {
  /** Shown as the inbox preview line; hidden in the email itself. */
  preheader: string;
  /** Small label above the heading, e.g. the school's name. */
  eyebrow?: string;
  heading: string;
  content: SafeHtml[];
  cta?: { label: string; url: string };
  /** A second, quieter link next to the button. */
  secondary?: { label: string; url: string };
  /** Muted notes below the button. */
  notes?: string[];
  /** Why the reader gets this email (shown in the footer). */
  footer?: string;
};

/** The hosted logo mark for the email header, or null (text "S" fallback) when no public URL is configured. */
function brandMarkUrl(): string | null {
  try {
    return `${appUrl()}/brand/skool-os-mark-96.png`;
  } catch {
    return null;
  }
}

/** Wraps content in the Skool OS email layout: table-based and inline-styled so it renders the same in Gmail, Outlook and Apple Mail. */
export function renderEmail(layout: Layout): string {
  const { cta, secondary } = layout;
  const logo = brandMarkUrl();
  const button = cta
    ? html`<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr>
<td style="border-radius:8px;background:${C.accentInk}"><a href="${cta.url}" target="_blank" style="display:inline-block;padding:13px 26px;font-family:${FONT};font-size:15px;font-weight:600;line-height:20px;color:#ffffff;text-decoration:none;border-radius:8px">${cta.label}</a></td>
${secondary ? html`<td style="padding-left:18px"><a href="${secondary.url}" target="_blank" style="font-family:${FONT};font-size:15px;font-weight:500;color:${C.accentInk};text-decoration:none">${secondary.label}</a></td>` : ""}
</tr></table>`
    : "";
  const fallback = cta
    ? html`<p style="margin:0 0 12px;font-size:12px;line-height:18px;color:${C.muted}">Button not working? Copy this link into your browser:<br><a href="${cta.url}" style="color:${C.accentInk};word-break:break-all">${cta.url}</a></p>`
    : "";

  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${layout.heading}</title>
</head>
<body style="margin:0;padding:0;background:${C.page};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${layout.preheader}${new SafeHtml("&#8199;&#65279;&#847; ".repeat(40))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page};font-family:${FONT}">
<tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 4px 18px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="width:28px;height:28px;border-radius:8px;background:${C.accent};text-align:center;vertical-align:middle;font-size:15px;font-weight:700;color:${C.ink};line-height:28px">${logo ? html`<img src="${logo}" width="28" height="28" alt="S" style="display:block;border:0;border-radius:8px">` : "S"}</td>
<td style="padding-left:10px;font-size:17px;font-weight:700;color:${C.ink};letter-spacing:-.02em">skool<span style="color:${C.accentInk}">&nbsp;os</span></td>
</tr></table>
</td></tr>
<tr><td style="background:${C.card};border:1px solid ${C.border};border-radius:14px;overflow:hidden">
<div style="height:4px;background:${C.accent};line-height:4px;font-size:0">&nbsp;</div>
<div style="padding:32px 32px 20px">
${layout.eyebrow ? html`<p style="margin:0 0 8px;font-size:12px;line-height:16px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${C.accentInk}">${layout.eyebrow}</p>` : ""}
<h1 style="margin:0 0 20px;font-size:22px;line-height:30px;font-weight:700;color:${C.ink};letter-spacing:-.01em">${layout.heading}</h1>
${layout.content}
${button}
${fallback}
${(layout.notes ?? []).map(note)}
</div>
</td></tr>
<tr><td style="padding:20px 8px 0;text-align:center;font-size:12px;line-height:18px;color:${C.muted}">
${layout.footer ? html`${layout.footer}<br>` : ""}Sent by Skool OS &middot; school management, simplified
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`.value;
}

// ---------------------------------------------------------------------------
// Emails
// ---------------------------------------------------------------------------

export function passwordResetEmail(to: string, details: { name: string; resetUrl: string; ttlMinutes: number }): Email {
  const { name, resetUrl, ttlMinutes } = details;
  return {
    to,
    subject: "Reset your Skool OS password",
    text: [
      `Hi ${name},`,
      "",
      "We received a request to reset the password for your Skool OS account:",
      "",
      `Name: ${name}`,
      `Email: ${to}`,
      "",
      `Open this link to choose a new password (valid for ${ttlMinutes} minutes):`,
      resetUrl,
      "",
      "If you didn't ask for this, you can ignore this email — your password won't change.",
    ].join("\n"),
    html: renderEmail({
      preheader: `Choose a new password — this link works for ${ttlMinutes} minutes.`,
      heading: "Reset your password",
      content: [
        paragraph(html`Hi ${strong(name)},`),
        paragraph(html`We received a request to reset the password for your Skool OS account (${strong(to)}). Choose a new one with the button below.`),
      ],
      cta: { label: "Choose a new password", url: resetUrl },
      notes: [
        `This link works once and expires in ${ttlMinutes} minutes.`,
        "If you didn't ask for this, you can ignore this email — your password won't change.",
      ],
    }),
  };
}

export function adminPasswordResetEmail(to: string, details: { name: string; password: string; loginUrl: string }): Email {
  return {
    to,
    subject: "Your Skool OS password has been reset",
    text: [
      `Hi ${details.name},`,
      "",
      "An administrator has reset the password for your account. Sign in with:",
      "",
      `Email: ${to}`,
      `Temporary password: ${details.password}`,
      "",
      `Sign in here: ${details.loginUrl}`,
      "",
      "You'll be asked to choose a new password when you sign in.",
    ].join("\n"),
    html: renderEmail({
      preheader: "An administrator reset your password. Here's how to sign in.",
      heading: "Your password has been reset",
      content: [
        paragraph(`Hi ${details.name},`),
        paragraph("An administrator has reset the password for your account. Sign in with these details:"),
        detailsCard([
          { label: "Email", value: to },
          { label: "Temporary password", value: details.password, mono: true },
        ]),
      ],
      cta: { label: "Sign in", url: details.loginUrl },
      notes: ["You'll be asked to choose a new password when you sign in."],
    }),
  };
}

/** A new school login (staff, parent or student) with its temporary password. */
export function accountWelcomeEmail(
  to: string,
  details: { name: string; schoolName: string; roleLabel: string; password: string; loginUrl: string; children?: string[] }
): Email {
  const children = details.children?.length ? details.children.join(", ") : null;
  return {
    to,
    subject: `Your ${details.schoolName} login on Skool OS`,
    text: [
      `Hi ${details.name},`,
      "",
      `${details.schoolName} has created a ${details.roleLabel} login for you on Skool OS.${children ? ` It covers: ${children}.` : ""} Sign in with:`,
      "",
      `Email: ${to}`,
      `Temporary password: ${details.password}`,
      "",
      `Sign in here: ${details.loginUrl}`,
      "",
      "You'll be asked to choose a new password the first time you sign in.",
    ].join("\n"),
    html: renderEmail({
      preheader: `Your ${details.roleLabel} login for ${details.schoolName} is ready.`,
      eyebrow: details.schoolName,
      heading: "Your login is ready",
      content: [
        paragraph(`Hi ${details.name},`),
        paragraph(html`${strong(details.schoolName)} has created a ${strong(details.roleLabel)} login for you on Skool OS. Sign in with these details:`),
        detailsCard([
          { label: "Email", value: to },
          { label: "Temporary password", value: details.password, mono: true },
          ...(children ? [{ label: details.children!.length === 1 ? "Child" : "Children", value: children }] : []),
        ]),
      ],
      cta: { label: "Sign in", url: details.loginUrl },
      notes: ["You'll be asked to choose a new password the first time you sign in."],
    }),
  };
}

/** A parent/student login moved to a new email address, with a fresh temporary password. */
export function loginEmailChangedEmail(to: string, details: { name: string; schoolName: string; password: string; loginUrl: string }): Email {
  return {
    to,
    subject: `Your ${details.schoolName} login email has changed`,
    text: [
      `Hi ${details.name},`,
      "",
      `${details.schoolName} updated the email on your Skool OS login to this address. Your old password no longer works. Sign in with:`,
      "",
      `Email: ${to}`,
      `Temporary password: ${details.password}`,
      "",
      `Sign in here: ${details.loginUrl}`,
      "",
      "You'll be asked to choose a new password when you sign in.",
    ].join("\n"),
    html: renderEmail({
      preheader: "Your login now uses this email address.",
      eyebrow: details.schoolName,
      heading: "Your login email has changed",
      content: [
        paragraph(`Hi ${details.name},`),
        paragraph(html`${strong(details.schoolName)} updated the email on your Skool OS login to this address. Your old password no longer works. Sign in with these details:`),
        detailsCard([
          { label: "Email", value: to },
          { label: "Temporary password", value: details.password, mono: true },
        ]),
      ],
      cta: { label: "Sign in", url: details.loginUrl },
      notes: ["You'll be asked to choose a new password when you sign in."],
    }),
  };
}

export function schoolWelcomeEmail(
  to: string,
  details: { schoolName: string; adminName: string; password: string; loginUrl: string }
): Email {
  return {
    to,
    subject: `Your School Admin login for ${details.schoolName}`,
    text: [
      `Hi ${details.adminName},`,
      "",
      `${details.schoolName} has been set up and you are its School Admin. Sign in with:`,
      "",
      `Email: ${to}`,
      `Password: ${details.password}`,
      "",
      `Sign in here: ${details.loginUrl}`,
      "",
      "You'll be asked to choose a new password the first time you sign in.",
    ].join("\n"),
    html: renderEmail({
      preheader: `${details.schoolName} is ready on Skool OS. Here's your School Admin login.`,
      eyebrow: details.schoolName,
      heading: "Welcome to Skool OS",
      content: [
        paragraph(`Hi ${details.adminName},`),
        paragraph(html`${strong(details.schoolName)} has been set up and you are its School Admin. Sign in with these details:`),
        detailsCard([
          { label: "Email", value: to },
          { label: "Password", value: details.password, mono: true },
        ]),
      ],
      cta: { label: "Sign in to Skool OS", url: details.loginUrl },
      notes: ["You'll be asked to choose a new password the first time you sign in."],
    }),
  };
}

export function renewalReminderEmail(
  to: string,
  details: { schoolName: string; planLabel: string; isTrial: boolean; daysLeft: number; endsOn: string; planUrl: string }
): Email {
  const what = details.isTrial ? `${details.planLabel} trial` : `${details.planLabel} plan`;
  const when = details.daysLeft <= 0 ? "today" : details.daysLeft === 1 ? "tomorrow" : `in ${details.daysLeft} days`;
  return {
    to,
    subject: `${details.schoolName}: your ${what} ends ${when}`,
    text: [
      `Your ${what} for ${details.schoolName} ends on ${details.endsOn}.`,
      "",
      "After that the school moves to Basic features until the plan is renewed. Reply to this email or contact your platform administrator to renew.",
      "",
      `See your plan: ${details.planUrl}`,
    ].join("\n"),
    html: renderEmail({
      preheader: `Your ${what} ends on ${details.endsOn}.`,
      eyebrow: details.schoolName,
      heading: `Your ${what} ends ${when}`,
      content: [
        paragraph(html`Your ${strong(what)} for ${strong(details.schoolName)} ends on ${strong(details.endsOn)}.`),
        paragraph("After that the school moves to Basic features until the plan is renewed. Reply to this email or contact your platform administrator to renew."),
      ],
      cta: { label: "See your plan", url: details.planUrl },
      footer: "You get this as a School Admin when your plan is close to ending.",
    }),
  };
}

export function platformInviteEmail(to: string, details: { roleLabel: string; password: string; loginUrl: string }): Email {
  return {
    to,
    subject: "You've been added as a Skool OS Super Admin",
    text: [
      `You now have a Super Admin (${details.roleLabel}) account. Sign in with:`,
      "",
      `Email: ${to}`,
      `Temporary password: ${details.password}`,
      "",
      `Sign in here: ${details.loginUrl}`,
      "",
      "You'll choose a new password when you first sign in.",
    ].join("\n"),
    html: renderEmail({
      preheader: `Your Super Admin (${details.roleLabel}) account is ready.`,
      eyebrow: "Platform team",
      heading: "You've been added as a Super Admin",
      content: [
        paragraph(html`You now have a Super Admin account with the ${strong(details.roleLabel)} role. Sign in with these details:`),
        detailsCard([
          { label: "Email", value: to },
          { label: "Temporary password", value: details.password, mono: true },
        ]),
      ],
      cta: { label: "Sign in", url: details.loginUrl },
      notes: ["You'll choose a new password when you first sign in."],
    }),
  };
}

/** How a school can pay a plan invoice: online (a link to its Plan page) and/or by hand to these bank/UPI details. */
type HowToPay = { number: string; payUrl?: string | null; payDetails?: { label: string; value: string }[] };

function howToPayText(d: HowToPay): string[] {
  const lines: string[] = [];
  if (d.payUrl) lines.push("", `Pay online (UPI, card or net banking): ${d.payUrl}`);
  if (d.payDetails?.length) lines.push("", `${d.payUrl ? "Or pay" : "Pay"} by bank transfer or UPI, quoting ${d.number}:`, ...d.payDetails.map((r) => `${r.label}: ${r.value}`));
  return lines;
}

function howToPayHtml(d: HowToPay): SafeHtml[] {
  if (!d.payDetails?.length) return [];
  return [
    paragraph(html`${d.payUrl ? "Or pay" : "Pay"} by bank transfer or UPI, quoting ${strong(d.number)} as the reference:`),
    detailsCard(d.payDetails.map((r) => ({ ...r, mono: r.label !== "Account name" && r.label !== "Bank" }))),
  ];
}

export function invoiceEmail(
  to: string,
  details: { schoolName: string; number: string; total: string; dueOn: string; period: string; pdf: Buffer; fileName: string } & HowToPay
): Email {
  return {
    to,
    subject: `Invoice ${details.number} for ${details.schoolName}`,
    text: [
      `Please find attached invoice ${details.number} for ${details.schoolName}.`,
      "",
      `Amount: ${details.total}`,
      `Period: ${details.period}`,
      `Due by: ${details.dueOn}`,
      ...howToPayText(details),
      "",
      "Reply to this email if you have any questions about it.",
    ].join("\n"),
    html: renderEmail({
      preheader: `${details.total} due by ${details.dueOn}. The PDF is attached.`,
      eyebrow: details.schoolName,
      heading: `Invoice ${details.number}`,
      content: [
        paragraph(html`Please find attached invoice ${strong(details.number)} for ${strong(details.schoolName)}.`),
        detailsCard([
          { label: "Amount", value: details.total, emphasis: true },
          { label: "Period", value: details.period },
          { label: "Due by", value: details.dueOn },
        ]),
        ...howToPayHtml(details),
      ],
      cta: details.payUrl ? { label: `Pay ${details.total} online`, url: details.payUrl } : undefined,
      notes: [`The invoice is attached as ${details.fileName}.`, "Reply to this email if you have any questions about it."],
    }),
    attachments: [{ filename: details.fileName, content: details.pdf, contentType: "application/pdf" }],
  };
}

export function invoiceOverdueEmail(
  to: string,
  details: { schoolName: string; number: string; total: string; dueOn: string; daysOverdue: number; pdf: Buffer; fileName: string } & HowToPay
): Email {
  const late = `${details.daysOverdue} day${details.daysOverdue === 1 ? "" : "s"}`;
  return {
    to,
    subject: `Reminder: invoice ${details.number} is ${late} overdue`,
    text: [
      `Invoice ${details.number} for ${details.schoolName} (${details.total}) was due on ${details.dueOn} and is now ${late} overdue.`,
      ...howToPayText(details),
      "",
      "If you have already paid, reply with the payment reference and we'll update our records. The invoice is attached again for convenience.",
    ].join("\n"),
    html: renderEmail({
      preheader: `${details.total} was due on ${details.dueOn}.`,
      eyebrow: details.schoolName,
      heading: `Invoice ${details.number} is ${late} overdue`,
      content: [
        paragraph(html`Invoice ${strong(details.number)} for ${strong(details.schoolName)} was due on ${strong(details.dueOn)} and hasn't been paid yet.`),
        detailsCard([
          { label: "Amount", value: details.total, emphasis: true },
          { label: "Was due", value: details.dueOn },
          { label: "Overdue by", value: late },
        ]),
        ...howToPayHtml(details),
        paragraph("If you have already paid, reply with the payment reference and we'll update our records."),
      ],
      cta: details.payUrl ? { label: `Pay ${details.total} online`, url: details.payUrl } : undefined,
      notes: [`The invoice is attached again as ${details.fileName}.`],
    }),
    attachments: [{ filename: details.fileName, content: details.pdf, contentType: "application/pdf" }],
  };
}

export function setupNudgeEmail(
  to: string,
  details: { name: string; schoolName: string; done: number; total: number; steps: { label: string; url: string }[]; settingsUrl: string }
): Email {
  const left = details.total - details.done;
  return {
    to,
    subject: `${details.schoolName}: ${left} step${left === 1 ? "" : "s"} left to finish setting up`,
    text: [
      `Hi ${details.name},`,
      "",
      `${details.schoolName} is ${details.done} of ${details.total} steps into getting set up on Skool OS. Here's what's left:`,
      "",
      ...details.steps.map((s) => `- ${s.label}: ${s.url}`),
      "",
      `Continue setting up: ${details.settingsUrl}`,
      "",
      "Reply to this email if anything is in the way and we'll help.",
    ].join("\n"),
    html: renderEmail({
      preheader: `${details.done} of ${details.total} steps done — here's what's left.`,
      eyebrow: details.schoolName,
      heading: `${left} step${left === 1 ? "" : "s"} left to finish setting up`,
      content: [
        paragraph(`Hi ${details.name},`),
        paragraph(html`${strong(details.schoolName)} is ${strong(`${details.done} of ${details.total}`)} steps into getting set up on Skool OS. Here's what's left:`),
        linkList(details.steps),
      ],
      cta: { label: "Continue setting up", url: details.settingsUrl },
      notes: ["Reply to this email if anything is in the way and we'll help."],
      footer: "You get this as a School Admin while your school's setup is unfinished.",
    }),
  };
}

export function weeklyDigestEmail(to: string, details: { name: string; lines: { label: string; count: number; url: string }[]; dashboardUrl: string }): Email {
  const items = details.lines.filter((l) => l.count > 0);
  return {
    to,
    subject: items.length ? `This week on Skool OS: ${items.map((l) => `${l.count} ${l.label}`).slice(0, 2).join(", ")}` : "This week on Skool OS: all clear",
    text: [
      `Hi ${details.name},`,
      "",
      items.length ? "Here's what needs attention on the platform this week:" : "Nothing needs attention on the platform this week.",
      "",
      ...items.map((l) => `- ${l.count} ${l.label}: ${l.url}`),
      "",
      `Open the dashboard: ${details.dashboardUrl}`,
      "",
      "You get this every Monday. Turn it off on your Account page.",
    ].join("\n"),
    html: renderEmail({
      preheader: items.length ? `${items.length} thing${items.length === 1 ? "" : "s"} need${items.length === 1 ? "s" : ""} attention this week.` : "Nothing needs attention this week.",
      eyebrow: "Weekly digest",
      heading: items.length ? "This week on the platform" : "All clear this week",
      content: [
        paragraph(`Hi ${details.name},`),
        paragraph(items.length ? "Here's what needs attention on the platform this week:" : "Nothing needs attention on the platform this week. Enjoy the quiet."),
        items.length ? linkList(items) : html``,
      ],
      cta: { label: "Open the dashboard", url: details.dashboardUrl },
      footer: "You get this every Monday. Turn it off on your Account page.",
    }),
  };
}
