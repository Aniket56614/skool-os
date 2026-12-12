import type { FormField } from "./form-dialog";

type Option = { value: string; label: string };

const ACTIVE_OPTIONS: Option[] = [
  { value: "true", label: "Active" },
  { value: "false", label: "Inactive" },
];

export const VEHICLE_TYPE_LABELS: Record<string, string> = { BUS: "Bus", MINI_BUS: "Mini bus", VAN: "Van", OTHER: "Other" };
export const VEHICLE_STATUS_LABELS: Record<string, string> = { ACTIVE: "Active", MAINTENANCE: "Under maintenance", RETIRED: "Retired" };

export const vehicleFields: FormField[] = [
  { name: "registrationNumber", label: "Registration number", type: "text", required: true, placeholder: "e.g. MH12AB1234" },
  {
    name: "type",
    label: "Type",
    type: "select",
    required: true,
    options: Object.entries(VEHICLE_TYPE_LABELS).map(([value, label]) => ({ value, label })),
  },
  { name: "makeModel", label: "Make / model", type: "text", placeholder: "e.g. Tata Starbus" },
  { name: "capacity", label: "Seating capacity", type: "number", required: true },
  {
    name: "status",
    label: "Status",
    type: "select",
    required: true,
    options: Object.entries(VEHICLE_STATUS_LABELS).map(([value, label]) => ({ value, label })),
  },
  { name: "insuranceExpiry", label: "Insurance expiry", type: "date" },
  { name: "fitnessExpiry", label: "Fitness certificate expiry", type: "date" },
  { name: "gpsDeviceId", label: "GPS device ID", type: "text", hint: "Leave blank until a tracker is installed." },
  { name: "notes", label: "Notes", type: "textarea" },
];

export function driverFields(staffOptions: Option[]): FormField[] {
  return [
    { name: "name", label: "Full name", type: "text", required: true },
    { name: "phone", label: "Mobile number", type: "phone", required: true },
    { name: "licenseNumber", label: "Licence number", type: "text", required: true },
    { name: "licenseExpiry", label: "Licence expiry", type: "date" },
    {
      name: "staffId",
      label: "Linked login",
      type: "select",
      options: staffOptions,
      hint: "Optional. A driver account can then see its own route.",
    },
    { name: "isActive", label: "Status", type: "select", required: true, options: ACTIVE_OPTIONS },
  ];
}

export function routeFields(vehicleOptions: Option[], driverOptions: Option[]): FormField[] {
  return [
    { name: "name", label: "Route name", type: "text", required: true, placeholder: "e.g. North Route" },
    { name: "attendantName", label: "Attendant", type: "text" },
    { name: "vehicleId", label: "Vehicle", type: "select", options: vehicleOptions },
    { name: "driverId", label: "Driver", type: "select", options: driverOptions },
    { name: "isActive", label: "Status", type: "select", required: true, options: ACTIVE_OPTIONS },
    { name: "description", label: "Description", type: "textarea" },
  ];
}

export const stopFields: FormField[] = [
  { name: "name", label: "Stop name", type: "text", required: true },
  { name: "sequence", label: "Order on route", type: "number", required: true, hint: "1 is the first stop." },
  { name: "pickupTime", label: "Pickup time", type: "time" },
  { name: "dropTime", label: "Drop time", type: "time" },
  { name: "address", label: "Address / landmark", type: "text" },
  { name: "latitude", label: "Latitude", type: "number", hint: "Optional, for future GPS features." },
  { name: "longitude", label: "Longitude", type: "number" },
];

/** Compliance badge input: how a document expiry date should be presented. */
/** Whole days from today (UTC) until `date`; negative once it has passed. */
export function daysUntil(date: Date, today = new Date()) {
  return Math.floor((date.getTime() - Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) / 86_400_000);
}

export function expiryState(date: Date | null, today = new Date()): { label: string; tone: "ok" | "soon" | "expired" | "none" } {
  if (!date) return { label: "—", tone: "none" };
  const days = daysUntil(date, today);
  const text = date.toLocaleDateString("en-IN", { timeZone: "UTC" });
  if (days < 0) return { label: `${text} (expired)`, tone: "expired" };
  if (days <= 30) return { label: `${text} (${days}d left)`, tone: "soon" };
  return { label: text, tone: "ok" };
}

export const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
