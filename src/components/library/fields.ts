import type { FormField } from "@/components/transport/form-dialog";

type Option = { value: string; label: string };

export function bookFields(sectionOptions: Option[], classOptions: Option[]): FormField[] {
  return [
    { name: "title", label: "Title", type: "text", required: true },
    { name: "author", label: "Author", type: "text", required: true },
    { name: "isbn", label: "ISBN", type: "text", placeholder: "e.g. 9780143127550", hint: "Optional, but stops the same book being added twice." },
    { name: "totalCopies", label: "Copies", type: "number", required: true },
    { name: "sectionId", label: "Section", type: "select", options: sectionOptions, hint: sectionOptions.length ? undefined : "Add sections under the Sections tab." },
    { name: "classIds", label: "For classes", type: "checkboxes", options: classOptions, hint: "Pick the classes this book is for. Leave all unpicked if it suits every class." },
    { name: "shelf", label: "Shelf / rack", type: "text", placeholder: "e.g. R3-S2" },
    { name: "publisher", label: "Publisher", type: "text" },
  ];
}

export const sectionFields: FormField[] = [
  { name: "name", label: "Section name", type: "text", required: true, placeholder: "e.g. Fiction, Reference, Hindi" },
  { name: "location", label: "Location", type: "text", placeholder: "e.g. Ground floor, racks 1–4" },
  { name: "description", label: "Description", type: "textarea" },
];

export const issueFields: FormField[] = [
  {
    name: "borrowerType",
    label: "Borrower",
    type: "select",
    required: true,
    options: [
      { value: "STUDENT", label: "Student" },
      { value: "STAFF", label: "Staff member" },
    ],
  },
  { name: "borrowerCode", label: "Admission no. / employee ID", type: "text", required: true, placeholder: "e.g. ADM-1001" },
  { name: "dueOn", label: "Due date", type: "date", hint: "Leave blank to use the standard loan period." },
  { name: "notes", label: "Notes", type: "textarea" },
];

export const returnFields: FormField[] = [
  {
    name: "outcome",
    label: "Outcome",
    type: "select",
    required: true,
    options: [
      { value: "RETURNED", label: "Returned" },
      { value: "LOST", label: "Lost / damaged beyond use" },
    ],
  },
  { name: "fineAmount", label: "Fine (₹)", type: "number", required: true, hint: "Pre-filled with the late fine. Set 0 to waive; add the book's cost if lost." },
  {
    name: "finePaid",
    label: "Fine paid now?",
    type: "select",
    required: true,
    options: [
      { value: "true", label: "Yes, collected" },
      { value: "false", label: "No, still owed" },
    ],
  },
  { name: "notes", label: "Notes", type: "textarea" },
];

export const librarySettingsFields: FormField[] = [
  { name: "libraryLoanDays", label: "Loan period (days)", type: "number", required: true },
  { name: "libraryFinePerDay", label: "Late fine per day (₹)", type: "number", required: true, hint: "0 turns late fines off." },
];

export const formatDay = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
