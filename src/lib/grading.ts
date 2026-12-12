/**
 * Exam grading. Each school can set its own grade bands and pass rule
 * (School.gradeBands / examPassRule / examPassPercent); these defaults — the
 * standard Indian school bands, pass in every subject — apply otherwise.
 */
export type GradeBand = { min: number; grade: string; fail?: boolean };
export type PassRule = "EACH_SUBJECT" | "AGGREGATE";
export type GradingPolicy = { bands: GradeBand[]; passRule: PassRule; passPercent: number };

export const DEFAULT_GRADE_BANDS: GradeBand[] = [
  { min: 91, grade: "A1" },
  { min: 81, grade: "A2" },
  { min: 71, grade: "B1" },
  { min: 61, grade: "B2" },
  { min: 51, grade: "C1" },
  { min: 41, grade: "C2" },
  { min: 33, grade: "D" },
  { min: 0, grade: "E", fail: true },
];

export const DEFAULT_POLICY: GradingPolicy = { bands: DEFAULT_GRADE_BANDS, passRule: "EACH_SUBJECT", passPercent: 33 };

/** Reads a stored band list, or null when it isn't a usable scale (falls back to the defaults). */
export function parseGradeBands(value: unknown): GradeBand[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const bands: GradeBand[] = [];
  for (const b of value) {
    if (!b || typeof b !== "object") return null;
    const { min, grade, fail } = b as Record<string, unknown>;
    if (typeof min !== "number" || !Number.isFinite(min) || typeof grade !== "string" || !grade.trim()) return null;
    bands.push({ min, grade: grade.trim(), ...(fail === true ? { fail: true } : {}) });
  }
  bands.sort((a, b) => b.min - a.min);
  // Every percentage needs a band, so the lowest must start at 0.
  return bands[bands.length - 1].min === 0 ? bands : null;
}

export function policyFromSchool(school: { gradeBands: unknown; examPassRule: string; examPassPercent: unknown }): GradingPolicy {
  return {
    bands: parseGradeBands(school.gradeBands) ?? DEFAULT_GRADE_BANDS,
    passRule: school.examPassRule === "AGGREGATE" ? "AGGREGATE" : "EACH_SUBJECT",
    passPercent: Number(school.examPassPercent ?? 33),
  };
}

export function gradeForPercentage(percentage: number, bands: GradeBand[] = DEFAULT_GRADE_BANDS): string {
  const band = bands.find((b) => percentage >= b.min);
  return band?.grade ?? bands[bands.length - 1]?.grade ?? "E";
}

export function isPassingGrade(grade: string, bands: GradeBand[] = DEFAULT_GRADE_BANDS): boolean {
  return !bands.find((b) => b.grade === grade)?.fail;
}

export type ReportCardSubjectInput = {
  subjectName: string;
  maxMarks: number;
  passingMarks: number;
  /** Null when no mark has been entered yet. */
  mark: { isAbsent: boolean; marksObtained: number | null; isExempt?: boolean; practicalMarks?: number | null } | null;
};

export type ReportCardRow = {
  subjectName: string;
  maxMarks: number;
  passingMarks: number;
  marksObtained: number | null;
  practicalMarks: number | null;
  isAbsent: boolean;
  isExempt: boolean;
  entered: boolean;
  grade: string | null;
  passed: boolean;
};

/**
 * Per-subject rows and the overall result for one student. Absent and
 * not-yet-entered papers count as 0 and as failed; exempt papers are left out
 * of the totals and the pass decision entirely. Under EACH_SUBJECT the student
 * must clear every paper's own pass mark (and the overall grade must pass);
 * under AGGREGATE only the overall percentage counts.
 */
export function summariseReportCard(subjects: ReportCardSubjectInput[], policy: GradingPolicy = DEFAULT_POLICY) {
  const rows: ReportCardRow[] = subjects.map((s) => {
    const { mark, maxMarks, passingMarks } = s;
    const isExempt = mark?.isExempt ?? false;
    const isAbsent = !isExempt && (mark?.isAbsent ?? false);
    const marksObtained = mark && !isExempt && !mark.isAbsent && mark.marksObtained !== null ? mark.marksObtained : null;
    const percentage = marksObtained !== null && maxMarks > 0 ? (marksObtained / maxMarks) * 100 : null;
    const grade = percentage !== null ? gradeForPercentage(percentage, policy.bands) : null;
    const passed = isExempt || (marksObtained !== null && marksObtained >= passingMarks);
    return {
      subjectName: s.subjectName,
      maxMarks,
      passingMarks,
      marksObtained,
      practicalMarks: marksObtained !== null ? (mark?.practicalMarks ?? null) : null,
      isAbsent,
      isExempt,
      entered: !!mark,
      grade,
      passed,
    };
  });

  const counted = rows.filter((r) => !r.isExempt);
  const totalObtained = counted.reduce((sum, r) => sum + (r.marksObtained ?? 0), 0);
  const totalMax = counted.reduce((sum, r) => sum + r.maxMarks, 0);
  const overallPercentage = totalMax > 0 ? (totalObtained / totalMax) * 100 : 0;
  const overallGrade = gradeForPercentage(overallPercentage, policy.bands);
  const overallPassed =
    counted.length > 0 &&
    (policy.passRule === "AGGREGATE"
      ? overallPercentage >= policy.passPercent
      : counted.every((r) => r.passed) && isPassingGrade(overallGrade, policy.bands));

  return { rows, totalObtained, totalMax, overallPercentage, overallGrade, overallPassed };
}
