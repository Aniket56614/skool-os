"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { runAlertScan } from "@/lib/alerts/engine";
import { alertSettingsSchema, type AlertSettingsInput } from "@/lib/validations/alert";
import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import type { ActionResult } from "./auth";

function revalidateAlertViews() {
  revalidatePath("/alerts");
  revalidatePath("/dashboard");
}

export async function runAlertScanNow(): Promise<ActionResult> {
  const session = await assertPermission("alerts.manage");
  if (!session.schoolId) return { error: "No school context." };

  const summary = await runAlertScan(session.schoolId);

  revalidateAlertViews();
  return {
    success: `Scan complete: ${summary.created + summary.reopened} new alert(s), ${summary.reminded} reminder(s), ${summary.resolved} resolved.`,
  };
}

export async function resolveAlert(alertId: string): Promise<ActionResult> {
  const session = await assertPermission("alerts.manage");
  if (!session.schoolId) return { error: "No school context." };

  const alert = await prisma.alert.findFirst({ where: { id: alertId, schoolId: session.schoolId } });
  if (!alert) return { error: "Alert not found." };
  if (alert.status === "RESOLVED") return { success: "Alert already resolved." };

  const resolved = await prisma.alert.update({ where: { id: alert.id }, data: { status: "RESOLVED", resolvedAt: new Date() } });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "Alert",
    entityId: alert.id,
    entityLabel: alert.title,
    before: alert,
    after: resolved,
  });

  revalidateAlertViews();
  return { success: "Alert resolved." };
}

export async function updateAlertSettings(input: AlertSettingsInput): Promise<ActionResult> {
  const session = await assertPermission("alerts.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = alertSettingsSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const before = await prisma.alertSetting.findUnique({ where: { schoolId: session.schoolId } });
  const settings = await prisma.alertSetting.upsert({
    where: { schoolId: session.schoolId },
    create: { schoolId: session.schoolId, ...parsed.data },
    update: parsed.data,
  });
  await recordAudit(session, {
    action: before ? "UPDATE" : "CREATE",
    entityType: "AlertSetting",
    entityId: settings.id,
    entityLabel: "Alert thresholds",
    before,
    after: settings,
  });

  revalidatePath("/alerts");
  return { success: "Alert thresholds saved." };
}
