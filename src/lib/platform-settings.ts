import "server-only";

import type { PlatformSettings } from "@prisma/client";
import { unguardedPrisma } from "@/lib/db";

export type Settings = Omit<PlatformSettings, "gstRate" | "updatedAt"> & { gstRate: number };

/** Values used until a Super Admin saves the settings for the first time (the column defaults). */
const DEFAULTS: Settings = {
  id: "default",
  businessName: "",
  businessAddress: "",
  businessGstin: null,
  businessState: null,
  gstRate: 18,
  autoInvoice: false,
  autoInvoiceDaysBefore: 15,
  ticketSlaHours: 24,
  maintenanceUntil: null,
  maintenanceMessage: null,
  bankAccountName: null,
  bankName: null,
  bankAccountNumber: null,
  bankIfsc: null,
  upiId: null,
};

/** The platform settings row (or the defaults when nothing has been saved yet). */
export async function getPlatformSettings(): Promise<Settings> {
  const row = await unguardedPrisma.platformSettings.findUnique({ where: { id: "default" } });
  if (!row) return DEFAULTS;
  const { updatedAt: _updatedAt, gstRate, ...rest } = row;
  return { ...rest, gstRate: Number(gstRate) };
}

export type Maintenance = { until: Date; message: string | null; scope: "platform" | "school" };

// Every signed-in request asks whether the platform is in maintenance, so the
// answer is kept for a short while per server instance instead of costing a
// database round trip each time.
const CACHE_MS = 30_000;
let cached: { at: number; value: Maintenance | null } | null = null;

/** Platform-wide maintenance, if running now. Cached for 30 seconds. */
export async function platformMaintenance(now = Date.now()): Promise<Maintenance | null> {
  if (!cached || now - cached.at > CACHE_MS) {
    const row = await unguardedPrisma.platformSettings
      .findUnique({ where: { id: "default" }, select: { maintenanceUntil: true, maintenanceMessage: true } })
      .catch(() => null);
    cached = {
      at: now,
      value: row?.maintenanceUntil ? { until: row.maintenanceUntil, message: row.maintenanceMessage, scope: "platform" } : null,
    };
  }
  return cached.value && cached.value.until.getTime() > now ? cached.value : null;
}

/** Called after the settings change, so this instance stops serving the old answer. */
export function forgetCachedMaintenance() {
  cached = null;
}

/** Maintenance in force for one school: its own read-only window, else the platform's. */
export async function maintenanceFor(
  school: { readOnlyUntil: Date | null; readOnlyMessage: string | null } | null,
  now = Date.now()
): Promise<Maintenance | null> {
  if (school?.readOnlyUntil && school.readOnlyUntil.getTime() > now) {
    return { until: school.readOnlyUntil, message: school.readOnlyMessage, scope: "school" };
  }
  return platformMaintenance(now);
}
