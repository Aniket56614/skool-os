import type { FormField } from "@/components/transport/form-dialog";

export function lessonPlanFields(): FormField[] {
  return [
    { name: "topics", label: "Topics this week", type: "textarea", required: true, placeholder: "e.g. Ch 4 Fractions: like & unlike fractions, adding fractions" },
    { name: "objectives", label: "Learning objectives", type: "textarea", placeholder: "By Friday students can…" },
    { name: "activities", label: "Teaching activities", type: "textarea", placeholder: "e.g. Fraction strips group work, board practice, worksheet" },
    { name: "resources", label: "Resources", type: "textarea", placeholder: "e.g. Textbook pg 52–58, smart board video" },
    { name: "assessment", label: "Homework & checking understanding", type: "textarea", placeholder: "e.g. Exit ticket on Thursday, Exercise 4.2 for homework" },
    {
      name: "submit",
      label: "When you save",
      type: "select",
      required: true,
      options: [
        { value: "true", label: "Submit for review" },
        { value: "false", label: "Keep as a draft" },
      ],
    },
  ];
}
