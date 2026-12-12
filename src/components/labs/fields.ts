import type { FormField } from "@/components/transport/form-dialog";
import { LAB_TYPE_LABELS } from "@/lib/labs";

type Option = { value: string; label: string };

export function labFields(inChargeOptions: Option[]): FormField[] {
  return [
    { name: "name", label: "Lab name", type: "text", required: true, placeholder: "e.g. Physics Lab 1" },
    { name: "type", label: "Type", type: "select", required: true, options: Object.entries(LAB_TYPE_LABELS).map(([value, label]) => ({ value, label })) },
    {
      name: "inChargeId",
      label: "In-charge",
      type: "select",
      options: inChargeOptions,
      hint: "This teacher or lab assistant can manage this lab's equipment and bookings — and no other lab's.",
    },
    { name: "location", label: "Location", type: "text", placeholder: "e.g. Block B, 2nd floor" },
    { name: "capacity", label: "Seats / workstations", type: "number" },
    {
      name: "isActive",
      label: "Status",
      type: "select",
      required: true,
      options: [
        { value: "true", label: "Open for bookings" },
        { value: "false", label: "Closed" },
      ],
    },
    { name: "notes", label: "Notes / safety rules", type: "textarea" },
  ];
}

export const equipmentFields: FormField[] = [
  { name: "name", label: "Item", type: "text", required: true, placeholder: "e.g. Compound microscope" },
  { name: "quantity", label: "Total quantity", type: "number", required: true },
  { name: "damagedQuantity", label: "Damaged / not working", type: "number", required: true },
  { name: "lastCheckedOn", label: "Last checked on", type: "date" },
  { name: "notes", label: "Notes", type: "textarea" },
];

export function bookingFields(sectionOptions: Option[]): FormField[] {
  return [
    { name: "date", label: "Date", type: "date", required: true },
    { name: "sectionId", label: "Class", type: "select", options: sectionOptions },
    { name: "startTime", label: "From", type: "time", required: true },
    { name: "endTime", label: "To", type: "time", required: true },
    { name: "purpose", label: "Purpose", type: "textarea", required: true, placeholder: "e.g. Practical: Ohm's law" },
  ];
}
