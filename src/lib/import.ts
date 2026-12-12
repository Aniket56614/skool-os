import type { AttendanceStatus, FeePaymentMode } from "@prisma/client";

/**
 * Shared helpers for the CSV bulk-import screens (staff, past attendance,
 * opening fee balances, past fee payments). Used on both the client (to
 * reshape parsed CSV rows) and the server (to validate them), so nothing
 * here may touch the database.
 */

export type ImportSkip = { row: number; reason: string };
export type ImportResult = { imported: number; skipped: ImportSkip[] };

/**
 * Parses the date formats school offices actually type into spreadsheets:
 * YYYY-MM-DD (the template format), DD-MM-YYYY and DD/MM/YYYY (Excel's
 * default for Indian locales). Returns a UTC-midnight Date suitable for
 * `@db.Date` columns, or null when the value is not a real calendar date.
 */
export function parseImportDate(value: string | undefined | null): Date | null {
  const v = (value ?? "").trim();
  let y: number, m: number, d: number;
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(v);
  if (match) {
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else {
    match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(v);
    if (!match) return null;
    [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  }
  const date = new Date(Date.UTC(y, m - 1, d));
  // Reject rollovers like 31-02-2025 → 03-03-2025.
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date;
}

/** True when the header looks like a date column in a register-style (one column per day) sheet. */
export function isDateHeader(header: string): boolean {
  return parseImportDate(header) !== null;
}

/** Today as a UTC-midnight date, for "not in the future" checks against parsed import dates. */
export function todayUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

const ATTENDANCE_CODES: Record<string, AttendanceStatus> = {
  P: "PRESENT",
  PRESENT: "PRESENT",
  A: "ABSENT",
  ABSENT: "ABSENT",
  LT: "LATE",
  LATE: "LATE",
  HD: "HALF_DAY",
  HALF_DAY: "HALF_DAY",
  HALFDAY: "HALF_DAY",
  LV: "LEAVE",
  LEAVE: "LEAVE",
};

/**
 * Maps a register code or word to an attendance status. A bare "L" is
 * deliberately rejected: registers use it for both Late and Leave, and
 * guessing wrong would silently corrupt attendance percentages.
 */
export function parseAttendanceStatus(value: string): AttendanceStatus | null {
  const key = value.trim().toUpperCase().replace(/[\s-]+/g, "_");
  return ATTENDANCE_CODES[key] ?? null;
}

/** Blank or "-" cells in a register mean "nothing recorded that day" (holiday, Sunday, not yet joined). */
export function isBlankAttendanceCell(value: string | undefined): boolean {
  const v = (value ?? "").trim();
  return v === "" || v === "-";
}

const PAYMENT_MODES: Record<string, FeePaymentMode> = {
  CASH: "CASH",
  CHEQUE: "CHEQUE",
  CHECK: "CHEQUE",
  DD: "CHEQUE",
  BANK: "BANK_TRANSFER",
  BANK_TRANSFER: "BANK_TRANSFER",
  TRANSFER: "BANK_TRANSFER",
  NEFT: "BANK_TRANSFER",
  RTGS: "BANK_TRANSFER",
  IMPS: "BANK_TRANSFER",
  UPI: "UPI",
  CARD: "CARD",
  ONLINE: "ONLINE_GATEWAY",
  ONLINE_GATEWAY: "ONLINE_GATEWAY",
};

/** Maps a payment-mode word to the enum; blank defaults to cash, the common case for old receipts. */
export function parsePaymentMode(value: string | undefined): FeePaymentMode | null {
  const key = (value ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (!key) return "CASH";
  return PAYMENT_MODES[key] ?? null;
}

/** Parses an amount like "12,500" or "₹ 12500.50". Returns null for blanks, junk and non-positive values. */
export function parseAmount(value: string | undefined): number | null {
  const cleaned = (value ?? "").replace(/[₹,\s]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100) / 100;
}

/**
 * A text cell Excel or Sheets would run as a formula (`=`, `+`, `-`, `@`, or a
 * leading tab/carriage return), prefixed with an apostrophe so it shows as
 * text. School names and other values typed by users end up in these files.
 */
function neutraliseFormula(cell: string | number): string {
  const s = String(cell);
  return typeof cell === "string" && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

/** Builds a downloadable CSV string, quoting any cell that needs it. */
export function toCsv(rows: (string | number)[][]): string {
  return (
    rows
      .map((r) =>
        r
          .map((cell) => {
            const s = neutraliseFormula(cell);
            return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
          })
          .join(",")
      )
      .join("\n") + "\n"
  );
}
