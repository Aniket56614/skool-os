/**
 * Column layouts shared by an entity's import template, its export and its importer, so an
 * exported file can be edited and imported straight back. `key` is the field the importer
 * reads; `label` is the header written to files. Headers are matched loosely (case, spaces and
 * punctuation ignored), so "Admission Number" and the older "admissionNumber" both work.
 */

export type ImportColumn = { key: string; label: string };

export const STUDENT_COLUMNS = [
  { key: "admissionNumber", label: "Admission Number" },
  { key: "firstName", label: "First Name" },
  { key: "lastName", label: "Last Name" },
  { key: "dob", label: "Date of Birth" },
  { key: "gender", label: "Gender" },
  { key: "className", label: "Class" },
  { key: "sectionName", label: "Section" },
  { key: "rollNumber", label: "Roll Number" },
  { key: "admissionDate", label: "Admission Date" },
  { key: "phone", label: "Phone" },
  { key: "email", label: "Email" },
  { key: "guardianName", label: "Guardian Name" },
  { key: "guardianPhone", label: "Guardian Phone" },
  { key: "guardianRelation", label: "Guardian Relation" },
  { key: "guardianEmail", label: "Guardian Email" },
] as const satisfies readonly ImportColumn[];

export const STAFF_COLUMNS = [
  { key: "employeeId", label: "Employee ID" },
  { key: "firstName", label: "First Name" },
  { key: "lastName", label: "Last Name" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "role", label: "Role" },
  { key: "designation", label: "Designation" },
  { key: "department", label: "Department" },
  { key: "gender", label: "Gender" },
  { key: "dob", label: "Date of Birth" },
  { key: "joiningDate", label: "Joining Date" },
  { key: "subjects", label: "Subjects" },
  { key: "address", label: "Address" },
] as const satisfies readonly ImportColumn[];

export const LIBRARY_BOOK_COLUMNS = [
  { key: "isbn", label: "ISBN" },
  { key: "title", label: "Title" },
  { key: "author", label: "Author" },
  { key: "section", label: "Section" },
  { key: "classes", label: "Classes" },
  { key: "shelf", label: "Shelf" },
  { key: "publisher", label: "Publisher" },
  { key: "copies", label: "Copies" },
] as const satisfies readonly ImportColumn[];

/** Books currently on loan. "Borrower Name" is for people reading the file; the importer goes by Borrower ID. */
export const LIBRARY_LOAN_COLUMNS = [
  { key: "isbn", label: "Book ISBN" },
  { key: "title", label: "Book Title" },
  { key: "borrowerType", label: "Borrower Type" },
  { key: "borrowerId", label: "Borrower ID" },
  { key: "borrowerName", label: "Borrower Name" },
  { key: "issuedOn", label: "Issued On" },
  { key: "dueOn", label: "Due On" },
] as const satisfies readonly ImportColumn[];

export const LAB_COLUMNS = [
  { key: "name", label: "Lab Name" },
  { key: "type", label: "Type" },
  { key: "location", label: "Location" },
  { key: "capacity", label: "Seats" },
  { key: "inCharge", label: "In-charge Employee ID" },
  { key: "status", label: "Status" },
  { key: "notes", label: "Notes" },
] as const satisfies readonly ImportColumn[];

export const LAB_EQUIPMENT_COLUMNS = [
  { key: "lab", label: "Lab Name" },
  { key: "item", label: "Item" },
  { key: "quantity", label: "Quantity" },
  { key: "damaged", label: "Damaged" },
  { key: "lastChecked", label: "Last Checked" },
  { key: "notes", label: "Notes" },
] as const satisfies readonly ImportColumn[];

/** Only Admission Number, Route and Stop are read on import; the rest is there so the export reads as a full transport list. */
export const TRANSPORT_STUDENT_COLUMNS = [
  { key: "admissionNumber", label: "Admission Number" },
  { key: "studentName", label: "Student Name" },
  { key: "className", label: "Class" },
  { key: "sectionName", label: "Section" },
  { key: "rollNumber", label: "Roll Number" },
  { key: "route", label: "Route" },
  { key: "stop", label: "Stop" },
  { key: "pickupTime", label: "Pickup Time" },
  { key: "dropTime", label: "Drop Time" },
  { key: "vehicle", label: "Vehicle" },
  { key: "driver", label: "Driver" },
  { key: "driverPhone", label: "Driver Phone" },
  { key: "guardianPhone", label: "Guardian Phone" },
] as const satisfies readonly ImportColumn[];

export type ColumnKey<C extends readonly ImportColumn[]> = C[number]["key"];

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Maps a file's header to a column key (by label or key), or returns it unchanged. */
export function headerToKey(header: string, columns: readonly ImportColumn[]): string {
  const h = squash(header);
  return columns.find((c) => squash(c.key) === h || squash(c.label) === h)?.key ?? header.trim();
}

/** Puts one entity's values in column order, ready for a file row. */
export function toColumnRow<C extends readonly ImportColumn[]>(
  columns: C,
  values: Record<ColumnKey<C>, string | number | null | undefined>
): (string | number | null | undefined)[] {
  return columns.map((c) => values[c.key as ColumnKey<C>]);
}
