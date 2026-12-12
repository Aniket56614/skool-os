"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { assertAuthenticated, assertPermission } from "@/lib/auth/guard";
import { recordAudit } from "@/lib/audit";
import { MESSAGE_LANGUAGES, sampleLocalization, renderLocalizedMessage, type MessageLanguage, type MessageLocalization } from "@/lib/messaging/languages";
import { notifyUsers } from "@/lib/notifications";
import type { ActionResult } from "./auth";

export async function setMessageLanguage(language: string): Promise<ActionResult> {
  const session = await assertAuthenticated();
  if (!Object.hasOwn(MESSAGE_LANGUAGES, language)) return { error: "Choose English, Hindi or Marathi." };
  await prisma.$transaction(async tx => {
    await tx.user.update({ where: { id: session.userId }, data: { messageLanguage: language } });
    if (session.schoolId && session.role === "PARENT") await tx.guardian.updateMany({ where: { userId: session.userId, schoolId: session.schoolId }, data: { messageLanguage: language } });
    await recordAudit(session, { action: "UPDATE", entityType: "User", entityId: session.userId, description: `Preferred message language: ${language}.` }, tx);
  });
  revalidatePath("/communication/languages"); revalidatePath("/account");
  return { success: "Language preference saved. Supported future messages use it after the school approves the translation." };
}

export async function setApprovedMessageLanguage(language: string, approved: boolean): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId || (language !== "hi" && language !== "mr") || typeof approved !== "boolean") return { error: "Choose Hindi or Marathi. English is always available." };
  await prisma.$transaction(async tx => {
    const before = await tx.schoolMessaging.findUnique({ where: { schoolId: session.schoolId! } });
    const current = before?.approvedLanguages ?? ["en"];
    const approvedLanguages = approved ? [...new Set([...current, "en", language])] : current.filter(item => item !== language);
    await tx.schoolMessaging.upsert({ where: { schoolId: session.schoolId! }, create: { schoolId: session.schoolId!, approvedLanguages }, update: { approvedLanguages } });
    await recordAudit(session, { action: "UPDATE", entityType: "SchoolMessaging", description: `${approved ? "Approved" : "Disabled"} ${language} message templates.` }, tx);
  });
  revalidatePath("/communication/languages");
  return { success: approved ? "Templates approved for future messages." : "Translations disabled. Messages fall back to English." };
}

export async function createLanguageTestNotification(key: string, language: string): Promise<ActionResult> {
  const session = await assertAuthenticated();
  if (!session.schoolId || !["absence", "feeReminder", "feeOverdue", "pickup"].includes(key) || !Object.hasOwn(MESSAGE_LANGUAGES, language)) return { error: "Choose a supported template and language." };
  const preview = renderLocalizedMessage(sampleLocalization(key as MessageLocalization["key"]), language, [language]);
  if (!preview) return { error: "Template unavailable." };
  await notifyUsers({ schoolId: session.schoolId, userIds: [session.userId], category: "GENERAL", title: `Language test · ${MESSAGE_LANGUAGES[language as MessageLanguage]}`, body: preview.body, createdById: session.userId, relatedEntityType: "MessageLanguageTest", event: null });
  revalidatePath("/notifications");
  return { success: "A sample notification was saved to your own inbox. No WhatsApp or SMS was sent." };
}
