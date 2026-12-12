import type { FormField } from "@/components/transport/form-dialog";
import { SOURCE_LABELS, STAGE_LABELS } from "@/lib/admissions";

type Option = { value: string; label: string };

const GENDER_OPTIONS: Option[] = [
  { value: "FEMALE", label: "Girl" },
  { value: "MALE", label: "Boy" },
  { value: "OTHER", label: "Other" },
];

export function enquiryFields(classOptions: Option[]): FormField[] {
  return [
    { name: "studentFirstName", label: "Child's first name", type: "text", required: true },
    { name: "studentLastName", label: "Child's last name", type: "text" },
    { name: "classId", label: "Applying for class", type: "select", options: classOptions },
    { name: "dob", label: "Date of birth", type: "date" },
    { name: "gender", label: "Gender", type: "select", options: GENDER_OPTIONS },
    { name: "previousSchool", label: "Current / previous school", type: "text" },
    { name: "guardianName", label: "Parent's name", type: "text", required: true },
    { name: "guardianRelation", label: "Relation", type: "text", placeholder: "e.g. Father, Mother" },
    { name: "guardianPhone", label: "Parent's mobile", type: "phone", required: true },
    { name: "guardianEmail", label: "Parent's email", type: "text" },
    {
      name: "source",
      label: "How did they hear about us?",
      type: "select",
      required: true,
      options: Object.entries(SOURCE_LABELS).map(([value, label]) => ({ value, label })),
    },
    { name: "followUpOn", label: "Next follow-up", type: "date", hint: "When to call or meet them next." },
    { name: "address", label: "Address", type: "textarea" },
    { name: "notes", label: "Notes", type: "textarea", placeholder: "Siblings in school, fee questions, transport needs…" },
  ];
}

export const stageFields: FormField[] = [
  {
    name: "stage",
    label: "Stage",
    type: "select",
    required: true,
    options: (["NEW", "CONTACTED", "VISITED", "APPLIED", "OFFERED", "LOST"] as const).map((s) => ({ value: s, label: STAGE_LABELS[s] })),
  },
  { name: "followUpOn", label: "Next follow-up", type: "date", hint: "Leave blank to keep the current date." },
  { name: "lostReason", label: "Why didn't they join?", type: "textarea", hint: "Needed only when marking as Lost, e.g. fees, distance, chose another school." },
];

export const noteFields: FormField[] = [
  { name: "body", label: "What happened?", type: "textarea", required: true, placeholder: "e.g. Called father, will visit on Saturday with documents." },
  { name: "followUpOn", label: "Next follow-up", type: "date" },
];

export function admitFields(sectionOptions: Option[], parentEmail?: string | null): FormField[] {
  return [
    { name: "admissionNumber", label: "Admission number", type: "text", required: true },
    { name: "sectionId", label: "Class & section", type: "select", required: true, options: sectionOptions },
    { name: "admissionDate", label: "Admission date", type: "date", required: true },
    { name: "rollNumber", label: "Roll number", type: "text" },
    { name: "dob", label: "Date of birth", type: "date", required: true },
    // Not marked required so an unknown gender shows "None" rather than silently defaulting; the action still insists on one.
    { name: "gender", label: "Gender", type: "select", options: GENDER_OPTIONS, hint: "Needed for the student record." },
    ...(parentEmail
      ? [
          {
            name: "parentLogin",
            label: "Parent portal",
            type: "checkboxes",
            options: [{ value: "yes", label: "Create parent login" }],
            hint: `Emails a temporary password to ${parentEmail}. A parent who already has a login gets this child added to it.`,
          } satisfies FormField,
        ]
      : []),
  ];
}

export const isoDay = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");
