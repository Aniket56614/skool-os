/** CBSE-style five-point scale for co-scholastic areas. */
export const CO_SCHOLASTIC_GRADES = [
  { grade: "A", label: "Outstanding" },
  { grade: "B", label: "Very good" },
  { grade: "C", label: "Good" },
  { grade: "D", label: "Satisfactory" },
  { grade: "E", label: "Needs improvement" },
] as const;

export const CO_SCHOLASTIC_GRADE_SET = new Set<string>(CO_SCHOLASTIC_GRADES.map((g) => g.grade));

/** The areas CBSE report cards carry; a school can rename, add or switch any off. */
export const DEFAULT_CO_SCHOLASTIC_AREAS = ["Work Education", "Art Education", "Health & Physical Education", "Discipline"];
