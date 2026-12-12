import { minutesToTime, timeToMinutes } from "@/lib/school-day";

/** Every slot start between `start` and `end` ("HH:mm"), `minutes` apart; a slot must finish by `end`. */
export function slotTimes(start: string, end: string, minutes: number): string[] {
  const from = timeToMinutes(start);
  const to = timeToMinutes(end);
  if (from === null || to === null || minutes <= 0) return [];
  const out: string[] = [];
  for (let t = from; t + minutes <= to; t += minutes) out.push(minutesToTime(t));
  return out;
}

/** Whether a section takes part in a session (an empty list means every section). */
export function sessionIncludes(session: { sectionIds: string[] }, sectionId: string): boolean {
  return session.sectionIds.length === 0 || session.sectionIds.includes(sectionId);
}

export const PTM_STATUS_LABELS = { BOOKED: "Booked", ATTENDED: "Attended", NO_SHOW: "Didn't come" } as const;
