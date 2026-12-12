import type { FormField } from "@/components/transport/form-dialog";

type SectionOption = { id: string; name: string; class: { name: string } };

/** The meeting form, shared by "Schedule PTM" and "Edit meeting" (which leaves out the ask-to-book question). */
export function ptmSessionFields(sections: SectionOption[], { askToNotify }: { askToNotify: boolean }): FormField[] {
  return [
    { name: "title", label: "Name", type: "text", required: true, placeholder: "e.g. Term 1 PTM" },
    { name: "date", label: "Date", type: "date", required: true },
    { name: "startTime", label: "Meetings start", type: "time", required: true },
    { name: "endTime", label: "Meetings end", type: "time", required: true },
    { name: "slotMinutes", label: "Minutes per family", type: "number", required: true, hint: "Each class teacher meets one family per slot." },
    ...(askToNotify
      ? [
          {
            name: "notify",
            label: "Ask families to book now?",
            type: "select",
            required: true,
            options: [
              { value: "yes", label: "Yes, notify parents" },
              { value: "no", label: "Not yet" },
            ],
          } satisfies FormField,
        ]
      : []),
    { name: "sectionIds", label: "Classes taking part", type: "checkboxes", options: sections.map((s) => ({ value: s.id, label: `${s.class.name}-${s.name}` })), hint: "Leave all unpicked for every class." },
    { name: "instructions", label: "Note for families", type: "textarea", placeholder: "e.g. Please bring the report card. Enter by Gate 2." },
  ];
}
