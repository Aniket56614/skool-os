/**
 * Timetable ⇄ spreadsheet. One sheet per section, laid out like a printed timetable:
 *
 *   Class 6-A       | Monday               | Tuesday               | …
 *   P1 08:00–08:40  | Maths / Rahul Sharma | English / Priya Verma |
 *   Lunch 11:00–…   | (break)              |                       |
 *
 * A cell is "Subject / Teacher / Room": subject by name or code, teacher by name or employee
 * ID (optional when the section's plan, or the school, has one teacher for that subject), room
 * optional. Pure functions: the server adds database clash checks on top.
 */

import type { XlsxSheet } from "@/lib/xlsx";

export type TtSection = { id: string; className: string; name: string };
export type TtDay = { value: number; label: string };
export type TtPeriod = { id: string; name: string; startTime: string; endTime: string; isBreak: boolean };
export type TtSubject = { id: string; name: string; code: string };
export type TtStaff = { id: string; name: string; employeeId: string; subjectIds: string[]; teaching: boolean };
export type TtRoom = { id: string; name: string };
export type TtPlan = { sectionId: string; subjectId: string; staffId: string | null };

export type TtRefs = {
  sections: TtSection[];
  days: TtDay[];
  periods: TtPeriod[];
  subjects: TtSubject[];
  staff: TtStaff[];
  rooms: TtRoom[];
  plans: TtPlan[];
};

export type ParsedSlot = { day: number; periodId: string; subjectId: string; staffId: string; roomId: string | null; cell: string };
export type ParsedSection = { sectionId: string; sheet: string; slots: ParsedSlot[] };
export type Problem = { sheet: string; cell?: string; message: string; level: "error" | "warning" };
export type ParseResult = { sections: ParsedSection[]; problems: Problem[] };

export const sectionLabel = (s: Pick<TtSection, "className" | "name">) => `${s.className}-${s.name}`;
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const periodLabel = (p: TtPeriod) => `${p.name} ${p.startTime}–${p.endTime}`;

function colLetter(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

// --- Writing ---------------------------------------------------------------------------------

export type SlotForSheet = { sectionId: string; day: number; periodId: string; subjectId: string; staffId: string; roomId: string | null };

/** One sheet per section; `slots` empty gives a blank template. */
export function buildTimetableSheets(refs: Omit<TtRefs, "plans">, slots: SlotForSheet[]): XlsxSheet[] {
  const subject = new Map(refs.subjects.map((s) => [s.id, s.name]));
  const room = new Map(refs.rooms.map((r) => [r.id, r.name]));
  const nameCount = new Map<string, number>();
  for (const s of refs.staff) nameCount.set(squash(s.name), (nameCount.get(squash(s.name)) ?? 0) + 1);
  // Two teachers share a name: add the employee ID so the file reads back unambiguously.
  const teacher = new Map(refs.staff.map((s) => [s.id, (nameCount.get(squash(s.name)) ?? 0) > 1 ? `${s.name} (${s.employeeId})` : s.name]));
  const at = new Map(slots.map((s) => [`${s.sectionId}|${s.day}|${s.periodId}`, s]));

  return refs.sections.map((section) => ({
    name: sectionLabel(section),
    header: [sectionLabel(section), ...refs.days.map((d) => d.label)],
    rows: refs.periods.map((p) => [
      periodLabel(p),
      ...refs.days.map((d) => {
        if (p.isBreak) return "(break)";
        const s = at.get(`${section.id}|${d.value}|${p.id}`);
        if (!s) return "";
        return [subject.get(s.subjectId), teacher.get(s.staffId), s.roomId ? room.get(s.roomId) : null].filter(Boolean).join(" / ");
      }),
    ]),
  }));
}

// --- Reading ---------------------------------------------------------------------------------

function matchDay(text: string, days: TtDay[]): TtDay | undefined {
  const v = squash(text);
  if (v.length < 2) return undefined;
  return days.find((d) => squash(d.label) === v) ?? (v.length >= 3 ? days.find((d) => squash(d.label).startsWith(v.slice(0, 3))) : undefined);
}

function matchPeriod(text: string, periods: TtPeriod[]): TtPeriod | undefined {
  const v = squash(text);
  if (!v) return undefined;
  const byName = periods.filter((p) => squash(p.name) && v.startsWith(squash(p.name))).sort((a, b) => squash(b.name).length - squash(a.name).length);
  // "P1" is a prefix of "P10": prefer a match whose start time is also in the label.
  const timed = byName.find((p) => text.includes(p.startTime));
  if (timed) return timed;
  if (byName[0]) return byName[0];
  return periods.find((p) => text.includes(p.startTime));
}

// "Class 6-A", "class 6a", "6-A" and "Grade 6 A" all name the same section.
const bareSection = (t: string) => squash(t).replace(/^(class|grade|std|standard)/, "");

function matchSection(texts: string[], sections: TtSection[]): TtSection | undefined {
  for (const t of texts) {
    const v = bareSection(t);
    if (!v) continue;
    const found = sections.find((s) => bareSection(sectionLabel(s)) === v);
    if (found) return found;
  }
  return undefined;
}

/** Splits "Maths / Rahul Sharma / Lab 2" (also "|", new lines, or " - "). */
export function splitCell(text: string): string[] {
  return text
    .split(/\s*[/|\n]\s*|\s+[-–]\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export function parseTimetableSheets(sheets: { name: string; rows: string[][] }[], refs: TtRefs): ParseResult {
  const problems: Problem[] = [];
  const parsed: ParsedSection[] = [];
  const staffById = new Map(refs.staff.map((s) => [s.id, s]));

  const findSubject = (t: string) => refs.subjects.find((s) => squash(s.name) === squash(t) || squash(s.code) === squash(t));
  const findRoom = (t: string) => refs.rooms.find((r) => squash(r.name) === squash(t));
  const findTeacher = (t: string): TtStaff | TtStaff[] | undefined => {
    const id = /\(([^)]+)\)\s*$/.exec(t)?.[1];
    const byId = refs.staff.find((s) => squash(s.employeeId) === squash(id ?? t));
    if (byId) return byId;
    const name = t.replace(/\([^)]*\)\s*$/, "");
    const byName = refs.staff.filter((s) => squash(s.name) === squash(name));
    return byName.length === 1 ? byName[0] : byName.length > 1 ? byName : undefined;
  };

  // Teacher/room → where they already are in this file, to catch clashes between sheets.
  const teacherAt = new Map<string, string>();
  const roomAt = new Map<string, string>();

  for (const sheet of sheets) {
    const rows = sheet.rows;
    const headerIdx = rows.slice(0, 6).findIndex((r) => r.slice(1).filter((c) => matchDay(c ?? "", refs.days)).length >= 2);
    const nonEmpty = rows.some((r) => r.some((c) => (c ?? "").trim()));
    if (headerIdx < 0) {
      if (nonEmpty) problems.push({ sheet: sheet.name, message: "Skipped: no row of day names (Monday, Tuesday, …) found.", level: "warning" });
      continue;
    }
    const header = rows[headerIdx];
    const section = matchSection([sheet.name, header[0] ?? "", ...rows.slice(0, headerIdx).flat()], refs.sections);
    if (!section) {
      problems.push({ sheet: sheet.name, message: `Skipped: couldn't tell which section this is. Name the sheet like "${refs.sections[0] ? sectionLabel(refs.sections[0]) : "Class 6-A"}".`, level: "error" });
      continue;
    }
    if (parsed.some((p) => p.sectionId === section.id)) {
      problems.push({ sheet: sheet.name, message: `Skipped: ${sectionLabel(section)} already appears in another sheet.`, level: "error" });
      continue;
    }

    const dayCols = header.map((c, j) => (j === 0 ? undefined : matchDay(c ?? "", refs.days)));
    const result: ParsedSection = { sectionId: section.id, sheet: sheet.name, slots: [] };
    const label = sectionLabel(section);

    for (let i = headerIdx + 1; i < rows.length; i++) {
      const row = rows[i] ?? [];
      const filled = row.slice(1).some((c) => (c ?? "").trim());
      const period = matchPeriod(row[0] ?? "", refs.periods);
      if (!period) {
        if (filled) problems.push({ sheet: sheet.name, cell: `A${i + 1}`, message: `Unknown period "${row[0] ?? ""}". Use the period names from the template.`, level: "error" });
        continue;
      }
      if (period.isBreak) continue;

      for (let j = 1; j < row.length; j++) {
        const text = (row[j] ?? "").trim();
        const day = dayCols[j];
        if (!text || !day || /^\(?break\)?$/i.test(text)) continue;
        const cell = `${colLetter(j)}${i + 1}`;
        const err = (message: string) => problems.push({ sheet: sheet.name, cell, message, level: "error" });

        const [subjectText, teacherText, roomText] = splitCell(text);
        const subject = findSubject(subjectText ?? "");
        if (!subject) {
          err(`Unknown subject "${subjectText}".`);
          continue;
        }

        let staff: TtStaff | undefined;
        if (teacherText) {
          const found = findTeacher(teacherText);
          if (Array.isArray(found)) {
            err(`More than one teacher is called "${teacherText}". Add the employee ID, e.g. "${found[0].name} (${found[0].employeeId})".`);
            continue;
          }
          if (!found) {
            err(`Unknown teacher "${teacherText}".`);
            continue;
          }
          staff = found;
        } else {
          const planned = refs.plans.find((p) => p.sectionId === section.id && p.subjectId === subject.id)?.staffId;
          const only = refs.staff.filter((s) => s.subjectIds.includes(subject.id));
          staff = planned ? staffById.get(planned) : only.length === 1 ? only[0] : undefined;
          if (!staff) {
            err(`No teacher for ${subject.name}. Write it as "${subject.name} / Teacher name".`);
            continue;
          }
        }
        if (!staff.teaching) {
          err(`${staff.name} isn't a teacher. Add subjects to their profile first.`);
          continue;
        }

        const key = `${day.value}|${period.id}`;
        const clash = teacherAt.get(`${staff.id}|${key}`);
        if (clash) {
          err(`${staff.name} is also with ${clash} at this time.`);
          continue;
        }

        let roomId: string | null = null;
        if (roomText) {
          const room = findRoom(roomText);
          const roomClash = room ? roomAt.get(`${room.id}|${key}`) : undefined;
          if (!room) problems.push({ sheet: sheet.name, cell, message: `Unknown room "${roomText}"; imported without a room.`, level: "warning" });
          else if (roomClash) problems.push({ sheet: sheet.name, cell, message: `${room.name} is also used by ${roomClash}; imported without a room.`, level: "warning" });
          else {
            roomId = room.id;
            roomAt.set(`${room.id}|${key}`, label);
          }
        }

        teacherAt.set(`${staff.id}|${key}`, label);
        result.slots.push({ day: day.value, periodId: period.id, subjectId: subject.id, staffId: staff.id, roomId, cell });
      }
    }
    parsed.push(result);
  }

  return { sections: parsed, problems };
}
