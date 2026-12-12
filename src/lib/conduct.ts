import type { ConductKind, ConductSeverity } from "@prisma/client";

/** Category keys stored on ConductRecord.category, grouped by kind. */
export const CONDUCT_CATEGORIES: Record<ConductKind, { value: string; label: string }[]> = {
  CONCERN: [
    { value: "DISCIPLINE", label: "Discipline / classroom behaviour" },
    { value: "BULLYING", label: "Bullying or fighting" },
    { value: "PUNCTUALITY", label: "Late / bunking" },
    { value: "UNIFORM", label: "Uniform / grooming" },
    { value: "HOMEWORK", label: "Homework not done" },
    { value: "HONESTY", label: "Cheating / dishonesty" },
    { value: "DEVICE", label: "Phone / device misuse" },
    { value: "WELLBEING", label: "Wellbeing / counselling" },
    { value: "HEALTH", label: "Health concern" },
    { value: "OTHER", label: "Other" },
  ],
  MERIT: [
    { value: "ACHIEVEMENT", label: "Achievement" },
    { value: "HELPFULNESS", label: "Kindness / helpfulness" },
    { value: "LEADERSHIP", label: "Leadership" },
    { value: "IMPROVEMENT", label: "Big improvement" },
    { value: "SPORTS", label: "Sports" },
    { value: "ARTS", label: "Arts / culture" },
    { value: "OTHER", label: "Other" },
  ],
};

export const ALL_CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  [...CONDUCT_CATEGORIES.CONCERN, ...CONDUCT_CATEGORIES.MERIT].map((c) => [c.value, c.label])
);

export const SEVERITY_LABELS: Record<ConductSeverity, string> = { LOW: "Minor", MEDIUM: "Moderate", HIGH: "Serious" };

/** Default points: merits add, concerns subtract more the more serious they are. */
export function defaultPoints(kind: ConductKind, severity: ConductSeverity): number {
  if (kind === "MERIT") return 2;
  return severity === "HIGH" ? -5 : severity === "MEDIUM" ? -2 : -1;
}

/** Concerns in this many days that raise a behaviour alert. */
export const CONCERN_ALERT_WINDOW_DAYS = 30;
export const CONCERN_ALERT_COUNT = 3;
