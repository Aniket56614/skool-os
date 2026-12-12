import { z } from "zod";

export const examSchema = z
  .object({
    name: z.string().trim().min(1, "Required").max(150),
    examType: z.string().trim().max(50).optional(),
    academicYearId: z.string().min(1, "Select an academic year"),
    startDate: z.coerce.date(),
    endDate: z.coerce.date(),
  })
  .refine((data) => data.endDate.getTime() >= data.startDate.getTime(), {
    message: "End date must be on or after the start date",
    path: ["endDate"],
  });
export type ExamInput = z.infer<typeof examSchema>;
export type ExamFormInput = z.input<typeof examSchema>;

export const examStatusValues = ["DRAFT", "SCHEDULED", "ONGOING", "COMPLETED"] as const;
export const examStatusSchema = z.enum(examStatusValues);
export type ExamStatusValue = z.infer<typeof examStatusSchema>;

export const updateExamStatusSchema = z.object({ status: examStatusSchema });
export type UpdateExamStatusInput = z.infer<typeof updateExamStatusSchema>;

export const examSubjectSchema = z
  .object({
    id: z.string().optional(),
    classId: z.string().min(1, "Select a class"),
    subjectId: z.string().min(1, "Select a subject"),
    maxMarks: z.coerce.number().positive("Must be greater than 0").max(1000, "Too large"),
    passingMarks: z.coerce.number().nonnegative("Cannot be negative").max(1000, "Too large"),
    examDate: z.coerce.date().optional(),
    startTime: z.string().trim().max(10).optional(),
    endTime: z.string().trim().max(10).optional(),
    /** Practical/internal share of maxMarks; empty = one-part paper. */
    practicalMaxMarks: z.coerce.number().positive("Must be greater than 0").max(1000).optional(),
    roomId: z.string().optional(),
    invigilatorId: z.string().optional(),
  })
  .refine((data) => data.passingMarks <= data.maxMarks, {
    message: "Passing marks cannot exceed max marks",
    path: ["passingMarks"],
  })
  .refine((data) => data.practicalMaxMarks === undefined || data.practicalMaxMarks < data.maxMarks, {
    message: "Practical marks must be less than the paper's max marks",
    path: ["practicalMaxMarks"],
  });
export type ExamSubjectInput = z.infer<typeof examSubjectSchema>;
export type ExamSubjectFormInput = z.input<typeof examSubjectSchema>;

export const addExamSubjectsSchema = z
  .object({
    classIds: z.array(z.string().min(1)).min(1, "Pick at least one class"),
    subjectIds: z.array(z.string().min(1)).min(1, "Pick at least one subject"),
    maxMarks: z.coerce.number().positive("Must be greater than 0").max(1000, "Too large"),
    passingMarks: z.coerce.number().nonnegative("Cannot be negative").max(1000, "Too large"),
  })
  .refine((data) => data.passingMarks <= data.maxMarks, {
    message: "Passing marks cannot exceed max marks",
    path: ["passingMarks"],
  });
export type AddExamSubjectsInput = z.infer<typeof addExamSubjectsSchema>;

/** Papers created together with a new exam: explicit class × subject pairs sharing one marking scheme. */
export const examPapersSchema = z
  .object({
    pairs: z.array(z.object({ classId: z.string().min(1), subjectId: z.string().min(1) })).max(2000),
    maxMarks: z.coerce.number().positive("Must be greater than 0").max(1000, "Too large"),
    passingMarks: z.coerce.number().nonnegative("Cannot be negative").max(1000, "Too large"),
  })
  .refine((data) => data.passingMarks <= data.maxMarks, {
    message: "Passing marks cannot exceed max marks",
    path: ["passingMarks"],
  });
export type ExamPapersInput = z.infer<typeof examPapersSchema>;

export const examMarkEntrySchema = z
  .object({
    studentId: z.string().min(1),
    /** The paper total (theory + practical for split papers). */
    marksObtained: z.coerce.number().nonnegative("Cannot be negative").optional(),
    practicalMarks: z.coerce.number().nonnegative("Cannot be negative").optional(),
    isAbsent: z.boolean().default(false),
    isExempt: z.boolean().default(false),
    remarks: z.string().trim().max(300).optional(),
  })
  .refine((entry) => entry.isAbsent || entry.isExempt || entry.marksObtained !== undefined, {
    message: "Enter marks or mark the student absent",
    path: ["marksObtained"],
  });

export const enterExamMarksSchema = z.object({
  examSubjectId: z.string().min(1),
  entries: z.array(examMarkEntrySchema).min(1),
});
export type EnterExamMarksInput = z.input<typeof enterExamMarksSchema>;

const timeString = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM")
  .optional()
  .or(z.literal("").transform(() => undefined));

/** The date-sheet planner saves every paper's slot in one go. */
export const schedulePapersSchema = z.object({
  papers: z
    .array(
      z.object({
        id: z.string().min(1),
        examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
        startTime: timeString,
        endTime: timeString,
      })
    )
    .min(1)
    .max(1000),
});
export type SchedulePapersInput = z.input<typeof schedulePapersSchema>;

export const examRemarksSchema = z.object({
  entries: z.array(z.object({ studentId: z.string().min(1), remark: z.string().trim().max(500) })).min(1).max(500),
});
export type ExamRemarksInput = z.infer<typeof examRemarksSchema>;

export const gradingPolicySchema = z
  .object({
    bands: z
      .array(z.object({ min: z.coerce.number().min(0).max(100), grade: z.string().trim().min(1, "Name every grade").max(10), fail: z.boolean().default(false) }))
      .min(2, "Add at least two grades")
      .max(15),
    passRule: z.enum(["EACH_SUBJECT", "AGGREGATE"]),
    passPercent: z.coerce.number().min(0).max(100),
  })
  .refine((d) => d.bands.some((b) => b.min === 0), { message: "One grade must start at 0%", path: ["bands"] })
  .refine((d) => new Set(d.bands.map((b) => b.min)).size === d.bands.length, { message: "Two grades start at the same percentage", path: ["bands"] })
  .refine((d) => new Set(d.bands.map((b) => b.grade.toLowerCase())).size === d.bands.length, { message: "Grade names must be different", path: ["bands"] });
export type GradingPolicyInput = z.input<typeof gradingPolicySchema>;

export const finalResultSchemeSchema = z
  .object({
    academicYearId: z.string().min(1),
    weights: z.array(z.object({ examId: z.string().min(1), weight: z.coerce.number().positive().max(100) })).min(1, "Pick at least one exam"),
  })
  .refine((d) => Math.abs(d.weights.reduce((a, w) => a + w.weight, 0) - 100) < 0.01, { message: "Weights must add up to 100%", path: ["weights"] })
  .refine((d) => new Set(d.weights.map((w) => w.examId)).size === d.weights.length, { message: "An exam is listed twice", path: ["weights"] });
export type FinalResultSchemeInput = z.input<typeof finalResultSchemeSchema>;
