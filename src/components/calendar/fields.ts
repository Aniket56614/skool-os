import type { FormField } from "@/components/transport/form-dialog";

type Option = { value: string; label: string };

export const EVENT_TYPE_OPTIONS: Option[] = [
  { value: "GENERAL", label: "Event" },
  { value: "MEETING", label: "Meeting" },
  { value: "SPORTS", label: "Sports" },
  { value: "CULTURAL", label: "Cultural" },
  { value: "CELEBRATION", label: "Celebration" },
  { value: "COMPETITION", label: "Competition" },
  { value: "TRIP", label: "Trip / excursion" },
  { value: "OTHER", label: "Other" },
];

export function eventFields(classOptions: Option[], withNotify: boolean): FormField[] {
  return [
    { name: "title", label: "Name", type: "text", required: true, placeholder: "e.g. Annual Sports Day" },
    { name: "type", label: "Type", type: "select", required: true, options: EVENT_TYPE_OPTIONS },
    {
      name: "audience",
      label: "Who it's for",
      type: "select",
      required: true,
      options: [
        { value: "EVERYONE", label: "Everyone" },
        { value: "FAMILIES", label: "Parents & students" },
        { value: "STAFF", label: "Staff only" },
      ],
    },
    { name: "location", label: "Where", type: "text", placeholder: "e.g. School ground" },
    { name: "startDate", label: "Starts", type: "date", required: true },
    { name: "endDate", label: "Ends", type: "date", hint: "Leave blank for a one-day event." },
    { name: "startTime", label: "From", type: "time", hint: "Leave both times blank for all day." },
    { name: "endTime", label: "Until", type: "time" },
    { name: "classIds", label: "Classes", type: "checkboxes", options: classOptions, hint: "Leave all unpicked for the whole school." },
    { name: "description", label: "Details", type: "textarea", placeholder: "What families should know or bring" },
    ...(withNotify
      ? [
          {
            name: "notify",
            label: "Tell people now?",
            type: "select" as const,
            required: true,
            options: [
              { value: "yes", label: "Yes, send a notification" },
              { value: "no", label: "No, just add it to the calendar" },
            ],
          },
        ]
      : []),
  ];
}
