import { z } from "zod";
import { OBSERVATION_CRITERIA } from "@/lib/observations";

const optionalText = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters`).optional();
const isoDate = (message: string) => z.string({ message }).trim().regex(/^\d{4}-\d{2}-\d{2}$/, message);

export const lessonPlanSchema = z.object({
  pair: z.string({ message: "Pick the class and subject" }).trim().regex(/^[^:]+:[^:]+$/, "Pick the class and subject"),
  weekStart: isoDate("Pick the week"),
  topics: z.string({ message: "List the topics you'll teach" }).trim().min(1, "List the topics you'll teach").max(3000, "Keep topics under 3000 characters"),
  objectives: optionalText(2000),
  activities: optionalText(3000),
  resources: optionalText(1500),
  assessment: optionalText(1500),
  submit: z.enum(["true", "false"]).optional(),
});

export const reviewLessonPlanSchema = z.object({
  decision: z.enum(["APPROVED", "CHANGES_REQUESTED"]),
  comment: optionalText(1500),
});

const rating = z.coerce.number().int().min(1).max(4);

export const observationSchema = z.object({
  staffId: z.string({ message: "Pick the teacher" }).min(1, "Pick the teacher"),
  observedOn: isoDate("Enter the date of the visit"),
  classLabel: optionalText(40),
  subjectName: optionalText(60),
  ...Object.fromEntries(OBSERVATION_CRITERIA.map((c) => [c.key, rating.optional()])),
  strengths: optionalText(2000),
  improvements: optionalText(2000),
  share: z.enum(["true", "false"]).optional(),
});

export const acknowledgeObservationSchema = z.object({
  teacherComment: optionalText(1500),
});
