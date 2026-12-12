export type TopicLike = { isCompleted: boolean };

/** Completed topics / total topics, rounded. A unit with zero topics counts as 0%. */
export function unitCompletionPercent(topics: TopicLike[]): number {
  if (topics.length === 0) return 0;
  const completed = topics.filter((t) => t.isCompleted).length;
  return Math.round((completed / topics.length) * 100);
}

/** Average of each unit's completion percent (not a pooled topic count) across a set of units. */
export function averageCompletionPercent(unitsTopics: TopicLike[][]): number {
  if (unitsTopics.length === 0) return 0;
  const total = unitsTopics.reduce((sum, topics) => sum + unitCompletionPercent(topics), 0);
  return Math.round(total / unitsTopics.length);
}

/** A unit is "delayed" when it has a target date in the past and isn't fully complete. */
export function isUnitDelayed(targetDate: Date | null, percent: number): boolean {
  if (!targetDate) return false;
  if (percent >= 100) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return targetDate.getTime() < today.getTime();
}

export function toDateInputValue(date: Date | null): string {
  if (!date) return "";
  return date.toISOString().slice(0, 10);
}

/**
 * Unit names are often entered as "Mathematics: Algebra"; inside a view that
 * already says which subject it is, drop that repeated prefix.
 */
export function displayUnitName(name: string, subjectName?: string): string {
  if (!subjectName) return name;
  const prefix = `${subjectName.toLowerCase()}:`;
  return name.toLowerCase().startsWith(prefix) ? name.slice(prefix.length).trim() || name : name;
}

/** Target dates are date-only (stored at UTC midnight), so format them in UTC: "30 Sep". */
export function formatTargetDate(date: Date): string {
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}
