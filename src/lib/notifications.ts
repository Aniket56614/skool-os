import "server-only";

import { after } from "next/server";
import { prisma } from "@/lib/db";
import type { NotificationCategory, NotificationChannel, UserRole } from "@prisma/client";
import { eventAudience, inferMessageEvent, outgoingText, type MessageEvent } from "@/lib/messaging/events";
import { loadSender, messagingStatus, sendMessage } from "@/lib/messaging/provider";
import { renderLocalizedMessage, messageLanguage, type MessageLocalization } from "@/lib/messaging/languages";

type CreateNotificationInput = {
  localization?: MessageLocalization;
  schoolId: string;
  category: NotificationCategory;
  title: string;
  body: string;
  userIds: string[];
  relatedEntityType?: string;
  relatedEntityId?: string;
  createdById?: string | null;
  /**
   * Which school event this is, for WhatsApp/SMS. Inferred from the category
   * and related record when left out; pass null to keep it in-app only.
   */
  event?: MessageEvent | null;
  /**
   * The students a family notification is about. Their guardians who have no
   * login (most parents, in many schools) still get the WhatsApp/SMS at the
   * number on file; the in-app part needs a login, as before.
   */
  familyOfStudentIds?: string[];
};

const FAMILY_ROLES: UserRole[] = ["PARENT", "STUDENT"];

/**
 * Central entry point for every notification the platform sends. Writes the
 * in-app feed (Notification + NotificationRecipient, read by the topbar bell
 * and /notifications) and, when the school has switched this event on for
 * WhatsApp or SMS, a NotificationDelivery row per reachable recipient, sent
 * after the response so a big class doesn't slow the page down.
 *
 * WhatsApp is preferred when both are on; SMS is the fallback when WhatsApp
 * fails. Recipients without a mobile number, who opted out, or outside the
 * event's audience (family vs staff) only get the in-app notification.
 */
export async function notifyUsers(input: CreateNotificationInput): Promise<void> {
  const recipientIds = [...new Set(input.userIds)];
  const studentIds = [...new Set(input.familyOfStudentIds ?? [])];
  if (recipientIds.length === 0 && studentIds.length === 0) return;

  const [preferences, languageSettings] = input.localization ? await Promise.all([
    prisma.user.findMany({ where: { id: { in: recipientIds }, schoolId: input.schoolId }, select: { id: true, messageLanguage: true } }),
    prisma.schoolMessaging.findUnique({ where: { schoolId: input.schoolId }, select: { approvedLanguages: true } }),
  ]) : [[], null];
  const languages = new Map(preferences.map(user => [user.id, user.messageLanguage]));

  const notification = await prisma.notification.create({
    data: {
      schoolId: input.schoolId,
      category: input.category,
      title: input.title,
      body: input.body,
      localization: input.localization,
      relatedEntityType: input.relatedEntityType,
      relatedEntityId: input.relatedEntityId,
      createdById: input.createdById ?? null,
      recipients: { create: recipientIds.map((userId) => {
        const translated = renderLocalizedMessage(input.localization, languages.get(userId) ?? "en", languageSettings?.approvedLanguages ?? ["en"]);
        return { userId, ...(translated ? { translatedTitle: translated.title, translatedBody: translated.body } : {}) };
      }) },
    },
  });

  const event = input.event === undefined ? inferMessageEvent(input.category, input.relatedEntityType) : input.event;
  if (!event) return;
  try {
    await queueOutsideDeliveries(notification.id, input.schoolId, event, recipientIds, studentIds);
  } catch (err) {
    // WhatsApp/SMS must never fail the action that raised the notification.
    console.error("[notifications] could not queue WhatsApp/SMS", err);
  }
}

/** The channel a school uses for an event right now, or null. */
async function channelFor(schoolId: string, event: MessageEvent): Promise<NotificationChannel | null> {
  const settings = await prisma.schoolMessaging.findUnique({ where: { schoolId } });
  if (!settings || !settings.events.includes(event)) return null;
  const status = messagingStatus(await loadSender(schoolId));
  if (settings.whatsappEnabled && status.whatsapp) return "WHATSAPP";
  if (settings.smsEnabled && status.sms) return "SMS";
  return null;
}

/** Start of today in India, for the daily cap. */
export function istDayStart(now = new Date()) {
  const key = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return new Date(`${key}T00:00:00+05:30`);
}

const CONTACT_SELECT = { id: true, phone: true, messageLanguage: true, guardian: { select: { phone: true } }, staff: { select: { phone: true } }, student: { select: { phone: true } } } as const;

/** A sendable mobile number for a user: their own, else their guardian, staff or student profile's. */
export function reachableNumber(u: { phone: string | null; guardian: { phone: string } | null; staff: { phone: string | null } | null; student: { phone: string | null } | null }) {
  const n = u.phone || u.guardian?.phone || u.staff?.phone || u.student?.phone || null;
  return n && /^\+\d{10,15}$/.test(n) ? n : null;
}

async function queueOutsideDeliveries(notificationId: string, schoolId: string, event: MessageEvent, userIds: string[], studentIds: string[]) {
  const channel = await channelFor(schoolId, event);
  if (!channel) return;
  const audience = eventAudience(event);
  const users = userIds.length
    ? await prisma.user.findMany({
        where: { id: { in: userIds }, isActive: true, messagingOptOut: false, role: audience === "family" ? { in: FAMILY_ROLES } : { notIn: [...FAMILY_ROLES, "SUPER_ADMIN"] } },
        select: CONTACT_SELECT,
      })
    : [];
  type Target = { userId: string | null; guardianId: string | null; toPhone: string; language: string };
  const targets: Target[] = users.flatMap((u) => {
    const n = reachableNumber(u);
    return n ? [{ userId: u.id, guardianId: null, toPhone: n, language: messageLanguage(u.messageLanguage) }] : [];
  });
  if (audience === "family" && studentIds.length) {
    // Guardians with no login: reached at the number the school has on file (once per number).
    const offline = await prisma.guardian.findMany({ where: { schoolId, userId: null, students: { some: { studentId: { in: studentIds } } } }, select: { id: true, phone: true, messageLanguage: true } });
    const seen = new Set(targets.map((t) => t.toPhone));
    for (const g of offline) {
      if (!/^\+\d{10,15}$/.test(g.phone) || seen.has(g.phone)) continue;
      seen.add(g.phone);
      targets.push({ userId: null, guardianId: g.id, toPhone: g.phone, language: messageLanguage(g.messageLanguage) });
    }
  }
  if (targets.length === 0) return;

  const [settings, sentToday] = await Promise.all([
    prisma.schoolMessaging.findUnique({ where: { schoolId }, select: { dailyLimit: true, approvedLanguages: true } }),
    prisma.notificationDelivery.count({ where: { channel: { in: ["WHATSAPP", "SMS"] }, createdAt: { gte: istDayStart() }, notification: { schoolId } } }),
  ]);
  const room = Math.max(0, (settings?.dailyLimit ?? 0) - sentToday);
  if (room === 0) {
    console.warn(`[notifications] school ${schoolId} reached its daily WhatsApp/SMS limit`);
    return;
  }
  await prisma.notificationDelivery.createMany({ data: targets.slice(0, room).map((t) => ({ notificationId, channel, ...t, language: settings?.approvedLanguages?.includes(t.language) ? t.language : "en" })) });

  const task = () => dispatchPending(notificationId);
  try {
    // After the response is sent, so a whole class of parents doesn't hold up the page.
    after(task);
  } catch {
    // Outside a request (cron jobs, scripts): send now.
    await task();
  }
}

/**
 * Sends every pending WhatsApp/SMS delivery of a notification, five at a
 * time, recording the provider's message id or the error on each row.
 */
export async function dispatchPending(notificationId: string): Promise<void> {
  const notification = await prisma.notification.findUnique({ where: { id: notificationId }, select: { title: true, body: true, localization: true, schoolId: true, school: { select: { name: true } } } });
  if (!notification) return;
  const deliveries = await prisma.notificationDelivery.findMany({ where: { notificationId, status: "PENDING", channel: { in: ["WHATSAPP", "SMS"] } } });
  if (deliveries.length === 0) return;
  const [users, settings, sender] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: deliveries.flatMap((d) => (d.userId ? [d.userId] : [])) } }, select: CONTACT_SELECT }),
    prisma.schoolMessaging.findUnique({ where: { schoolId: notification.schoolId }, select: { smsEnabled: true } }),
    // The school's own Twilio account when it has one, else the platform's.
    loadSender(notification.schoolId),
  ]);
  const numberOf = new Map(users.map((u) => [u.id, reachableNumber(u)]));
  const smsFallback = !!settings?.smsEnabled && messagingStatus(sender).sms;

  const queue = [...deliveries];
  const worker = async () => {
    for (let d = queue.shift(); d; d = queue.shift()) {
      // The number captured when queued, else the login's current one.
      const to = d.toPhone ?? (d.userId ? numberOf.get(d.userId) : null);
      if (!to) {
        await prisma.notificationDelivery.update({ where: { id: d.id }, data: { status: "SKIPPED", error: "No mobile number" } });
        continue;
      }
      const channel = d.channel as "WHATSAPP" | "SMS";
      const translated = renderLocalizedMessage(notification.localization, d.language ?? "en", [d.language ?? "en"]);
      const template = { schoolName: notification.school.name, title: translated?.title ?? notification.title, body: translated?.body ?? notification.body };
      const result = await sendMessage({ channel, to, text: outgoingText(template.schoolName, template.title, template.body, channel), template }, sender);
      await prisma.notificationDelivery.update({
        where: { id: d.id },
        data: result.ok ? { status: "SENT", sentAt: new Date(), providerMessageId: result.id } : { status: "FAILED", error: result.error },
      });
      if (!result.ok && channel === "WHATSAPP" && smsFallback) {
        const sms = await sendMessage({ channel: "SMS", to, text: outgoingText(template.schoolName, template.title, template.body, "SMS") }, sender);
        await prisma.notificationDelivery.create({
          data: { notificationId, userId: d.userId, guardianId: d.guardianId, toPhone: to, channel: "SMS", language: d.language ?? "en", ...(sms.ok ? { status: "SENT" as const, sentAt: new Date(), providerMessageId: sms.id } : { status: "FAILED" as const, error: sms.error }) },
        });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(5, queue.length) }, worker));
}

/** Resolves to the userIds of every guardian linked to the given students. */
export async function guardianUserIdsForStudents(studentIds: string[]): Promise<string[]> {
  if (studentIds.length === 0) return [];
  const links = await prisma.studentGuardian.findMany({
    where: { studentId: { in: studentIds } },
    select: { guardian: { select: { userId: true } } },
  });
  return [...new Set(links.map((l) => l.guardian.userId).filter((id): id is string => !!id))];
}

/** Convenience wrapper: notify every guardian of the given students. */
export async function notifyGuardiansOfStudents(
  input: Omit<CreateNotificationInput, "userIds"> & { studentIds: string[] }
): Promise<void> {
  const { studentIds, ...rest } = input;
  const userIds = await guardianUserIdsForStudents(studentIds);
  await notifyUsers({ ...rest, userIds, familyOfStudentIds: studentIds });
}

/** Where the topbar bell / notifications page should link a notification to. */
export function notificationHref(
  category: NotificationCategory,
  relatedEntityId?: string | null,
  relatedEntityType?: string | null
): string {
  // Platform notifications are GENERAL too, but don't point at a message thread.
  if (relatedEntityType === "PlatformAnnouncement") return "/notifications";
  if (relatedEntityType === "PickupPass") return "/pickup";
  if (relatedEntityType === "MessageLanguageTest") return "/communication/languages";
  if (relatedEntityType === "SupportTicket") return relatedEntityId ? `/help/${relatedEntityId}` : "/help";
  if (relatedEntityType === "SupportAccessRequest") return "/help";
  if (relatedEntityType === "SchoolEvent") return "/calendar";
  if (relatedEntityType === "PtmSession") return relatedEntityId ? `/ptm/${relatedEntityId}` : "/ptm";
  if (relatedEntityType === "LessonPlan") return relatedEntityId ? `/lesson-plans/${relatedEntityId}` : "/lesson-plans";
  if (relatedEntityType === "ClassObservation") return relatedEntityId ? `/observations/${relatedEntityId}` : "/observations";
  if (relatedEntityType === "Substitution") return "/dashboard";
  if (relatedEntityType === "ConductRecord") return "/conduct";
  if (relatedEntityType === "CertificateRequest" || relatedEntityType === "ConcessionRequest") return "/requests";
  if (relatedEntityType === "Approvals") return "/approvals";
  if (relatedEntityType === "Invoice") return "/plan#invoices-heading";
  if (relatedEntityType === "Payslip") return relatedEntityId ? `/payroll/payslips/${relatedEntityId}` : "/payroll";
  if (relatedEntityType === "PayrollRun") return relatedEntityId ? `/payroll/runs/${relatedEntityId}` : "/payroll";
  switch (category) {
    case "ATTENDANCE":
      return "/attendance/students";
    case "FEES":
      return "/fees";
    case "HOMEWORK":
      return relatedEntityId ? `/homework/${relatedEntityId}` : "/homework";
    case "EXAM":
      return "/exams";
    case "NOTICE":
      return "/notices";
    case "GENERAL":
      return relatedEntityId ? `/messages/${relatedEntityId}` : "/notifications";
    default:
      return "/notifications";
  }
}
