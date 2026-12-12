/**
 * Timetable auto-fill. Places each section's planned periods (subject + teacher + periods/week)
 * into its free cells so that:
 *   - a teacher is never in two places at once (across all sections, incl. ones not being filled),
 *   - a subject is spread across the week (at most ceil(periods / days) a day where possible),
 *   - the same subject isn't put in back-to-back periods when another option exists,
 *   - teachers' days stay balanced.
 * Existing slots are kept and counted towards the plan. Pure and deterministic (seeded), so the
 * same input gives the same timetable.
 */

export type PlanRow = { subjectId: string; staffId: string | null; periodsPerWeek: number };
export type Slot = { sectionId: string; day: number; periodId: string; subjectId: string; staffId: string };

export type GenerateInput = {
  days: number[];
  /** Teaching periods in day order (breaks already removed). */
  periodIds: string[];
  sections: { sectionId: string; plan: PlanRow[] }[];
  /** Every slot already in the timetable this year, any section. Kept as is. */
  existing: Slot[];
  seed?: number;
  attempts?: number;
};

export type Unplaced = { sectionId: string; subjectId: string; missing: number; reason: string };
export type GenerateResult = { placed: Slot[]; unplaced: Unplaced[] };

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateTimetable(input: GenerateInput): GenerateResult {
  const attempts = input.attempts ?? 12;
  let best: GenerateResult | null = null;
  for (let i = 0; i < attempts; i++) {
    const result = attempt(input, (input.seed ?? 1) + i * 7919);
    const missing = (r: GenerateResult) => r.unplaced.reduce((n, u) => n + u.missing, 0);
    if (!best || missing(result) < missing(best)) best = result;
    if (missing(best) === 0) break;
  }
  return best!;
}

function attempt(input: GenerateInput, seed: number): GenerateResult {
  const random = rng(seed);
  const { days, periodIds } = input;
  const cellKey = (day: number, periodId: string) => `${day}|${periodId}`;

  // Teacher → busy cells, and teacher → periods per day (for balancing).
  const teacherBusy = new Map<string, Set<string>>();
  const teacherDayLoad = new Map<string, Map<number, number>>();
  const occupy = (staffId: string, day: number, periodId: string) => {
    if (!teacherBusy.has(staffId)) teacherBusy.set(staffId, new Set());
    teacherBusy.get(staffId)!.add(cellKey(day, periodId));
    if (!teacherDayLoad.has(staffId)) teacherDayLoad.set(staffId, new Map());
    const load = teacherDayLoad.get(staffId)!;
    load.set(day, (load.get(day) ?? 0) + 1);
  };
  for (const s of input.existing) occupy(s.staffId, s.day, s.periodId);

  const placed: Slot[] = [];
  const unplaced: Unplaced[] = [];

  // Fill the most demanding sections first; they have the fewest options.
  const sections = [...input.sections].sort(
    (a, b) => b.plan.reduce((n, p) => n + p.periodsPerWeek, 0) - a.plan.reduce((n, p) => n + p.periodsPerWeek, 0)
  );

  for (const section of sections) {
    // This section's grid: cell → subject (existing slots first).
    const grid = new Map<string, string>();
    for (const s of input.existing) if (s.sectionId === section.sectionId) grid.set(cellKey(s.day, s.periodId), s.subjectId);

    const subjectDayCount = (subjectId: string, day: number) =>
      periodIds.reduce((n, p) => n + (grid.get(cellKey(day, p)) === subjectId ? 1 : 0), 0);

    type Need = { row: PlanRow & { staffId: string }; remaining: number; cap: number };
    const needs: Need[] = [];
    for (const row of section.plan) {
      const already = [...grid.values()].filter((sub) => sub === row.subjectId).length;
      const remaining = row.periodsPerWeek - already;
      if (remaining <= 0) continue;
      if (!row.staffId) {
        unplaced.push({ sectionId: section.sectionId, subjectId: row.subjectId, missing: remaining, reason: "No teacher in the plan" });
        continue;
      }
      needs.push({ row: { ...row, staffId: row.staffId }, remaining, cap: Math.ceil(row.periodsPerWeek / days.length) });
    }

    const freeCells = () => days.flatMap((day) => periodIds.filter((p) => !grid.has(cellKey(day, p))).map((p) => ({ day, periodId: p })));

    const options = (need: Need, strict: boolean) =>
      freeCells().filter(({ day, periodId }) => {
        if (teacherBusy.get(need.row.staffId)?.has(cellKey(day, periodId))) return false;
        return !strict || subjectDayCount(need.row.subjectId, day) < need.cap;
      });

    while (needs.some((n) => n.remaining > 0)) {
      // Most constrained subject next (fewest places it can still go).
      const open = needs.filter((n) => n.remaining > 0);
      const scored = open.map((n) => ({ n, strict: options(n, true), loose: options(n, false) }));
      scored.sort((a, b) => (a.strict.length || a.loose.length + 1000) - (b.strict.length || b.loose.length + 1000) || random() - 0.5);
      const { n: need, strict, loose } = scored[0];
      const candidates = strict.length > 0 ? strict : loose;

      if (candidates.length === 0) {
        const anyFree = freeCells().length > 0;
        unplaced.push({
          sectionId: section.sectionId,
          subjectId: need.row.subjectId,
          missing: need.remaining,
          reason: anyFree ? "Teacher is busy in every free period" : "No free periods left in this section",
        });
        need.remaining = 0;
        continue;
      }

      const score = ({ day, periodId }: { day: number; periodId: string }) => {
        const idx = periodIds.indexOf(periodId);
        const neighbours = [periodIds[idx - 1], periodIds[idx + 1]].filter(Boolean).map((p) => grid.get(cellKey(day, p)));
        return (
          subjectDayCount(need.row.subjectId, day) * 10 +
          (neighbours.includes(need.row.subjectId) ? 6 : 0) +
          (teacherDayLoad.get(need.row.staffId)?.get(day) ?? 0) * 2 +
          random()
        );
      };
      const pick = candidates.reduce((a, b) => (score(b) < score(a) ? b : a));

      grid.set(cellKey(pick.day, pick.periodId), need.row.subjectId);
      occupy(need.row.staffId, pick.day, pick.periodId);
      placed.push({ sectionId: section.sectionId, day: pick.day, periodId: pick.periodId, subjectId: need.row.subjectId, staffId: need.row.staffId });
      need.remaining -= 1;
    }
  }

  return { placed, unplaced };
}
