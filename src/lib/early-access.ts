/**
 * Features released to chosen schools before everyone (set on a school's
 * Settings tab). To put a feature in early access, add it here, then guard
 * its UI and actions with `hasEarlyAccess(session, "<key>")`; when it's ready
 * for everyone, remove the entry and the checks.
 */

export type EarlyAccessFeature = { key: string; label: string; description: string };

export const EARLY_ACCESS_FEATURES: EarlyAccessFeature[] = [
  // { key: "smart-timetable", label: "Smart timetable builder", description: "Builds a clash-free timetable from teacher loads." },
];

const KEYS = new Set(EARLY_ACCESS_FEATURES.map((f) => f.key));

export function isEarlyAccessKey(key: string): boolean {
  return KEYS.has(key);
}

/** Whether the signed-in user's school has this early-access feature switched on. */
export function hasEarlyAccess(session: { earlyAccess?: readonly string[] | null }, key: string): boolean {
  return KEYS.has(key) && !!session.earlyAccess?.includes(key);
}
