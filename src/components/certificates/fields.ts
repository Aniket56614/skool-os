import type { FormField } from "@/components/transport/form-dialog";
import { CONDUCT_OPTIONS } from "@/lib/validations/certificates";
import { PROMOTION_LABELS } from "@/lib/certificates";

const conduct: FormField = {
  name: "conduct",
  label: "Conduct",
  type: "select",
  required: true,
  options: CONDUCT_OPTIONS.map((c) => ({ value: c, label: c })),
};

const common: FormField[] = [
  { name: "admissionNumber", label: "Admission number", type: "text", required: true, placeholder: "e.g. ADM-1001" },
  { name: "issuedOn", label: "Date of issue", type: "date", required: true },
];

const remarks: FormField = { name: "remarks", label: "Remarks", type: "textarea", hint: "Printed on the certificate." };

export const bonafideFields: FormField[] = [
  ...common,
  { name: "purpose", label: "Purpose", type: "text", required: true, placeholder: "e.g. passport application, bank account, scholarship" },
  remarks,
];

export const characterFields: FormField[] = [...common, conduct, remarks];

export const transferFields: FormField[] = [
  ...common,
  { name: "leavingDate", label: "Date of leaving", type: "date", required: true },
  { name: "reason", label: "Reason for leaving", type: "text", required: true, placeholder: "e.g. Parents relocating, Passed out" },
  conduct,
  {
    name: "promotion",
    label: "Qualified for promotion?",
    type: "select",
    required: true,
    options: Object.entries(PROMOTION_LABELS).map(([value, label]) => ({ value, label })),
  },
  { name: "feesPaidUpTo", label: "Fees paid up to", type: "text", placeholder: "e.g. March 2027" },
  {
    name: "markTransferred",
    label: "Student status",
    type: "select",
    required: true,
    options: [
      { value: "true", label: "Mark the student as Transferred" },
      { value: "false", label: "Leave the status as it is" },
    ],
  },
  remarks,
];

export const cancelFields: FormField[] = [{ name: "reason", label: "Why is it being cancelled?", type: "textarea", required: true, placeholder: "e.g. Issued with a wrong date; reissued as TC/2026/0012" }];
