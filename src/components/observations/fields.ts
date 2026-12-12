import type { FormField } from "@/components/transport/form-dialog";
import { OBSERVATION_CRITERIA, RATING_LABELS } from "@/lib/observations";

const ratingOptions = [4, 3, 2, 1].map((n) => ({ value: String(n), label: `${n} · ${RATING_LABELS[n]}` }));

export function observationFields(staffOptions: { value: string; label: string }[] | null, withShare: boolean): FormField[] {
  return [
    ...(staffOptions ? [{ name: "staffId", label: "Teacher", type: "select" as const, required: true, options: staffOptions }] : []),
    { name: "observedOn", label: "Date of visit", type: "date", required: true },
    { name: "classLabel", label: "Class", type: "text", placeholder: "e.g. 7-B" },
    { name: "subjectName", label: "Subject", type: "text", placeholder: "e.g. Science" },
    ...OBSERVATION_CRITERIA.map((c) => ({ name: c.key, label: c.label, type: "select" as const, options: ratingOptions })),
    { name: "strengths", label: "What went well", type: "textarea" },
    { name: "improvements", label: "Next steps for the teacher", type: "textarea" },
    ...(withShare
      ? [
          {
            name: "share",
            label: "Share with the teacher now?",
            type: "select" as const,
            required: true,
            options: [
              { value: "true", label: "Yes, share it" },
              { value: "false", label: "Not yet (keep as a private draft)" },
            ],
          },
        ]
      : []),
  ];
}
