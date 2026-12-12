/** What an observer rates in a classroom visit, each on a 1–4 scale. */
export const OBSERVATION_CRITERIA = [
  { key: "planning", label: "Lesson planning & objectives" },
  { key: "knowledge", label: "Subject knowledge & explanation" },
  { key: "engagement", label: "Student engagement & participation" },
  { key: "management", label: "Classroom management" },
  { key: "assessment", label: "Checking understanding & feedback" },
  { key: "resources", label: "Use of time & teaching aids" },
] as const;

export type ObservationCriterion = (typeof OBSERVATION_CRITERIA)[number]["key"];

export const RATING_LABELS: Record<number, string> = { 1: "Needs support", 2: "Developing", 3: "Good", 4: "Outstanding" };

export function parseRatings(value: unknown): Partial<Record<ObservationCriterion, number>> {
  if (!value || typeof value !== "object") return {};
  const out: Partial<Record<ObservationCriterion, number>> = {};
  for (const c of OBSERVATION_CRITERIA) {
    const v = (value as Record<string, unknown>)[c.key];
    if (typeof v === "number" && v >= 1 && v <= 4) out[c.key] = v;
  }
  return out;
}

/** The overall rating: the rounded average of the criteria that were rated. */
export function overallRating(ratings: Partial<Record<ObservationCriterion, number>>): number {
  const values = Object.values(ratings).filter((v): v is number => typeof v === "number");
  if (values.length === 0) return 0;
  return Math.round(values.reduce((a, b) => a + b, 0) / values.length);
}
