import type { AttendanceStatus } from "@prisma/client";

/**
 * Pure helpers over already-fetched attendance rows — no Prisma calls here,
 * so they're cheap to reuse across the report/alerts pages and the student
 * detail page's attendance card.
 */

export function computeAttendancePercentage(records: { status: AttendanceStatus }[]): number | null {
  if (records.length === 0) return null;
  const score = records.reduce((sum, r) => {
    if (r.status === "PRESENT" || r.status === "LATE") return sum + 1;
    if (r.status === "HALF_DAY") return sum + 0.5;
    return sum;
  }, 0);
  return Math.round((score / records.length) * 1000) / 10;
}

export function computeMonthlySummary(records: { status: AttendanceStatus }[]) {
  const counts: Record<AttendanceStatus, number> = {
    PRESENT: 0,
    ABSENT: 0,
    LATE: 0,
    HALF_DAY: 0,
    LEAVE: 0,
  };
  for (const r of records) counts[r.status] += 1;
  return {
    counts,
    totalMarked: records.length,
    percentage: computeAttendancePercentage(records),
  };
}

/**
 * Flags entities (students or staff) with either too many absences or too
 * low an attendance percentage in the supplied window of records.
 */
export function findFrequentAbsentees<T extends { records: { status: AttendanceStatus }[] }>(
  entities: T[],
  options: { minAbsences?: number; minPercentage?: number } = {}
): (T & { absenceCount: number; percentage: number | null })[] {
  const { minAbsences = 3, minPercentage = 75 } = options;
  return entities
    .map((entity) => {
      const absenceCount = entity.records.filter((r) => r.status === "ABSENT").length;
      const percentage = computeAttendancePercentage(entity.records);
      return { ...entity, absenceCount, percentage };
    })
    .filter((entity) => entity.absenceCount >= minAbsences || (entity.percentage !== null && entity.percentage < minPercentage));
}
