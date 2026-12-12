import type { ConductKind } from "@prisma/client";
import type { FormField } from "@/components/transport/form-dialog";
import { CONDUCT_CATEGORIES } from "@/lib/conduct";

type Option = { value: string; label: string };

/**
 * The log form. Staff who can see the whole school pick a student by
 * admission number; teachers pick from the students they teach.
 */
export function conductFields(kind: ConductKind, opts: { students?: Option[]; canManage: boolean; editing?: boolean }): FormField[] {
  const who: FormField[] = opts.editing
    ? []
    : opts.students
      ? [{ name: "studentId", label: "Student", type: "select", required: true, options: opts.students }]
      : [{ name: "admissionNumber", label: "Admission number", type: "text", required: true, placeholder: "e.g. ADM-1001" }];
  return [
    ...who,
    { name: "category", label: "Category", type: "select", required: true, options: CONDUCT_CATEGORIES[kind] },
    { name: "occurredOn", label: "Date", type: "date", required: true },
    ...(kind === "CONCERN"
      ? [
          {
            name: "severity",
            label: "How serious?",
            type: "select" as const,
            required: true,
            options: [
              { value: "LOW", label: "Minor" },
              { value: "MEDIUM", label: "Moderate" },
              { value: "HIGH", label: "Serious (tells the principal now)" },
            ],
          },
        ]
      : []),
    { name: "title", label: kind === "MERIT" ? "What did they do?" : "What happened?", type: "text", required: true, placeholder: kind === "MERIT" ? "e.g. Helped a new student settle in" : "e.g. Pushed a classmate during break" },
    { name: "description", label: "Details", type: "textarea" },
    ...(kind === "CONCERN"
      ? [
          { name: "actionTaken", label: "Action taken", type: "textarea" as const, placeholder: "e.g. Spoke to the student, called parents" },
          { name: "followUpOn", label: "Follow up on", type: "date" as const },
        ]
      : []),
    {
      name: "shareWithParent",
      label: "Share with parents?",
      type: "select",
      required: true,
      options: [
        { value: "false", label: "No, school only" },
        { value: "true", label: "Yes, show it in the parent app" },
      ],
    },
    ...(opts.canManage && kind === "CONCERN"
      ? [
          {
            name: "confidential",
            label: "Confidential?",
            type: "select" as const,
            required: true,
            hint: "Confidential notes (e.g. counselling) are hidden from teachers and parents.",
            options: [
              { value: "false", label: "No" },
              { value: "true", label: "Yes, leadership only" },
            ],
          },
        ]
      : []),
  ];
}
