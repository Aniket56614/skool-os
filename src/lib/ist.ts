/**
 * Date-times shown to people are in Indian time, whatever timezone the server
 * runs in (production servers run in UTC).
 */
const DATE_TIME = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** "16 Oct 2026, 3:30 pm" in Indian time. */
export function istDateTime(date: Date | string): string {
  return DATE_TIME.format(typeof date === "string" ? new Date(date) : date);
}

/** The value for an `<input type="datetime-local">` showing this instant in Indian time. */
export function istInputValue(date: Date): string {
  const shifted = new Date(date.getTime() + 330 * 60_000);
  return shifted.toISOString().slice(0, 16);
}

/** Reads an `<input type="datetime-local">` value as Indian time; null when empty or invalid. */
export function fromIstInput(value: string): Date | null {
  if (!value) return null;
  const date = new Date(`${value}:00+05:30`);
  return Number.isNaN(date.getTime()) ? null : date;
}
