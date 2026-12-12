import { DEFAULT_POLICY, gradeForPercentage, type GradingPolicy } from "@/lib/grading";

/**
 * Year-end result: each exam's percentage, weighted (e.g. unit tests 20% +
 * half yearly 30% + annual 50%) into one figure, graded and ranked. A student
 * missing an exam's result counts 0 for it and shows as incomplete.
 */
export type SchemeWeight = { examId: string; weight: number };
export type ExamPercent = { examId: string; studentId: string; percentage: number; complete: boolean };
export type FinalRow = {
  studentId: string;
  perExam: Record<string, number | null>;
  weighted: number;
  grade: string;
  complete: boolean;
  promoted: boolean;
  rank: number | null;
};

export function parseWeights(value: unknown): SchemeWeight[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((w): w is { examId: string; weight: number } => !!w && typeof w.examId === "string" && typeof w.weight === "number")
    .map((w) => ({ examId: w.examId, weight: w.weight }));
}

export function buildFinalResults(studentIds: string[], weights: SchemeWeight[], percents: ExamPercent[], policy: GradingPolicy = DEFAULT_POLICY): FinalRow[] {
  const key = (e: string, s: string) => `${e}:${s}`;
  const byKey = new Map(percents.map((p) => [key(p.examId, p.studentId), p]));

  const rows: FinalRow[] = studentIds.map((studentId) => {
    const perExam: Record<string, number | null> = {};
    let weighted = 0;
    let complete = weights.length > 0;
    for (const w of weights) {
      const p = byKey.get(key(w.examId, studentId));
      perExam[w.examId] = p?.complete ? p.percentage : null;
      if (!p?.complete) complete = false;
      weighted += ((p?.complete ? p.percentage : 0) * w.weight) / 100;
    }
    return {
      studentId,
      perExam,
      weighted,
      grade: gradeForPercentage(weighted, policy.bands),
      complete,
      promoted: complete && weighted >= policy.passPercent,
      rank: null,
    };
  });

  const pct = (r: FinalRow) => Math.round(r.weighted * 100);
  const ranked = rows.filter((r) => r.complete).sort((a, b) => pct(b) - pct(a));
  ranked.forEach((r, i) => {
    r.rank = i > 0 && pct(ranked[i - 1]) === pct(r) ? ranked[i - 1].rank : i + 1;
  });
  return rows;
}
