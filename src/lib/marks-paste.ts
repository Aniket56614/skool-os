/**
 * Turns marks copied from a spreadsheet into per-student values for the marks
 * entry sheet. Two shapes are understood:
 *
 * - one column of values: applied in the order the students are listed;
 * - a key column (roll number, admission number or full name) followed by the
 *   value(s): matched to students by that key, in any order.
 *
 * A value is a number, "AB"/"absent" or "EX"/"exempt". Split papers take two
 * numbers per row: theory then practical. A header row is skipped.
 */
export type PasteStudent = { id: string; name: string; rollNumber: string | null; admissionNumber?: string };
export type PastedValue = { status: "present" | "absent" | "exempt"; marks?: string; practical?: string };
export type PasteResult = { values: Record<string, PastedValue>; unmatched: string[]; mode: "ordered" | "keyed" };

const ABSENT = new Set(["ab", "abs", "absent", "a"]);
const EXEMPT = new Set(["ex", "exempt", "exempted", "e"]);

function cellsOf(line: string) {
  return (line.includes("\t") ? line.split("\t") : line.split(/,|;|\s{2,}/)).map((c) => c.trim()).filter((c) => c !== "");
}

function valueOf(cells: string[], split: boolean): PastedValue | null {
  const first = cells[0]?.toLowerCase();
  if (first === undefined) return null;
  if (ABSENT.has(first)) return { status: "absent" };
  if (EXEMPT.has(first)) return { status: "exempt" };
  const n = Number(cells[0]);
  if (!Number.isFinite(n)) return null;
  if (split && cells[1] !== undefined && Number.isFinite(Number(cells[1]))) return { status: "present", marks: String(n), practical: String(Number(cells[1])) };
  return { status: "present", marks: String(n) };
}

export function parsePastedMarks(text: string, students: PasteStudent[], split = false): PasteResult {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const rows = lines.map(cellsOf).filter((c) => c.length > 0);

  // Keyed when most rows carry a key column: a non-value first cell, or one
  // more number than the paper needs (2 numbers on a one-part paper = roll + marks).
  const keyedRow = (c: string[]) => (valueOf(c, split) === null ? c.length >= 2 : c.length >= (split ? 3 : 2));
  const looksKeyed = rows.filter(keyedRow).length >= Math.ceil(rows.length / 2);

  const values: Record<string, PastedValue> = {};
  const unmatched: string[] = [];

  if (!looksKeyed) {
    const data = rows.filter((c, i) => !(i === 0 && valueOf(c, split) === null));
    data.forEach((c, i) => {
      const v = valueOf(c, split);
      const st = students[i];
      if (!st) unmatched.push(c.join(" "));
      else if (v) values[st.id] = v;
      else unmatched.push(c.join(" "));
    });
    return { values, unmatched, mode: "ordered" };
  }

  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const byKey = new Map<string, string>();
  for (const st of students) {
    if (st.rollNumber) byKey.set(norm(st.rollNumber), st.id);
    if (st.admissionNumber) byKey.set(norm(st.admissionNumber), st.id);
    byKey.set(norm(st.name), st.id);
  }
  rows.forEach((c, i) => {
    const v = valueOf(c.slice(1), split);
    if (!v) {
      if (i > 0) unmatched.push(c.join(" "));
      return;
    }
    const id = byKey.get(norm(c[0]));
    if (id) values[id] = v;
    else unmatched.push(c.join(" "));
  });
  return { values, unmatched, mode: "keyed" };
}
