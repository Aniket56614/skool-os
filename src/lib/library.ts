import type { Prisma } from "@prisma/client";

/** Pure library rules, shared by the actions and pages (and unit-tested). */

const DAY_MS = 86_400_000;

/** Midnight UTC of `date`'s calendar day — the app stores dates as UTC days. */
export function utcDay(date = new Date()) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function addDays(date: Date, days: number) {
  return new Date(utcDay(date).getTime() + days * DAY_MS);
}

/** Whole days a loan is past its due date on `on` (0 when not late). */
export function overdueDays(dueOn: Date, on = new Date()) {
  return Math.max(0, Math.round((utcDay(on).getTime() - utcDay(dueOn).getTime()) / DAY_MS));
}

/** The late fine owed if the book comes back on `on`, in rupees. */
export function suggestedFine(dueOn: Date, finePerDay: number, on = new Date()) {
  return Math.round(overdueDays(dueOn, on) * finePerDay * 100) / 100;
}

/**
 * How a book's classes read everywhere: "Class 4, 5", "Nursery, Class 1" or,
 * for a book tagged with no class, "All classes".
 */
export function classesLabel(classes: { name: string; order?: number }[]) {
  if (classes.length === 0) return "All classes";
  const sorted = [...classes].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  const numbered = sorted.map((c) => /^class\s+(.+)$/i.exec(c.name.trim()));
  if (numbered.every(Boolean)) return `Class ${numbered.map((m) => m![1]).join(", ")}`;
  return sorted.map((c) => c.name).join(", ");
}

/**
 * Turns spreadsheet text such as "Class 4; Class 5", "4, 5" or "All" into
 * class ids. Returns the names it couldn't match so the row can be skipped.
 */
export function matchClasses(value: string | undefined, classes: { id: string; name: string }[]) {
  const tokens = (value ?? "").split(/[;,|]/).map((t) => t.trim()).filter(Boolean);
  if (tokens.length === 0 || tokens.some((t) => /^all( classes)?$/i.test(t))) return { ids: [] as string[], unknown: [] as string[] };
  const squash = (s: string) => s.toLowerCase().replace(/^class\s*/, "").replace(/\s+/g, "");
  const ids: string[] = [];
  const unknown: string[] = [];
  for (const token of tokens) {
    const hit = classes.find((c) => c.name.toLowerCase() === token.toLowerCase()) ?? classes.find((c) => squash(c.name) === squash(token));
    if (hit) ids.push(hit.id);
    else unknown.push(token);
  }
  return { ids: [...new Set(ids)], unknown };
}

/** Copies on the shelf: everything not currently issued. */
export function availableCopies(totalCopies: number, onLoan: number) {
  return Math.max(0, totalCopies - onLoan);
}

/**
 * The Books list filters, shared by the page and its export so both return the
 * same rows. A class shows its own books plus those meant for every class.
 */
export function bookListWhere(schoolId: string, f: { q?: string; section?: string; classId?: string }): Prisma.LibraryBookWhereInput {
  const q = f.q?.trim() ?? "";
  const section = f.section ?? "ALL";
  const classId = f.classId ?? "ALL";
  return {
    schoolId,
    ...(section === "NONE" ? { sectionId: null } : section !== "ALL" ? { sectionId: section } : {}),
    AND: [
      ...(classId !== "ALL" ? [{ OR: [{ classes: { some: { id: classId } } }, { classes: { none: {} } }] }] : []),
      ...(q
        ? [
            {
              OR: [
                { title: { contains: q, mode: "insensitive" as const } },
                { author: { contains: q, mode: "insensitive" as const } },
                { isbn: { contains: q.replace(/-/g, ""), mode: "insensitive" as const } },
              ],
            },
          ]
        : []),
    ],
  };
}
