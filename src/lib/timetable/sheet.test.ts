import { describe, expect, it } from "vitest";
import { buildWorkbook } from "@/lib/xlsx";
import { readXlsxSheets } from "@/lib/read-spreadsheet";
import { buildTimetableSheets, parseTimetableSheets, splitCell, type TtRefs } from "./sheet";

const refs: TtRefs = {
  sections: [
    { id: "6a", className: "Class 6", name: "A" },
    { id: "6b", className: "Class 6", name: "B" },
  ],
  days: [
    { value: 1, label: "Monday" },
    { value: 2, label: "Tuesday" },
  ],
  periods: [
    { id: "p1", name: "P1", startTime: "08:00", endTime: "08:40", isBreak: false },
    { id: "brk", name: "Lunch", startTime: "08:40", endTime: "09:00", isBreak: true },
    { id: "p2", name: "P2", startTime: "09:00", endTime: "09:40", isBreak: false },
  ],
  subjects: [
    { id: "maths", name: "Maths", code: "MATH" },
    { id: "eng", name: "English", code: "ENG" },
    { id: "sci", name: "Science", code: "SCI" },
  ],
  staff: [
    { id: "rahul", name: "Rahul Sharma", employeeId: "EMP001", subjectIds: ["maths"], teaching: true },
    { id: "priya", name: "Priya Verma", employeeId: "EMP002", subjectIds: ["eng"], teaching: true },
    { id: "anita", name: "Anita Desai", employeeId: "EMP003", subjectIds: ["sci"], teaching: true },
    { id: "anita2", name: "Anita Desai", employeeId: "EMP009", subjectIds: ["sci"], teaching: true },
    { id: "driver", name: "Ramesh Kumar", employeeId: "DRV1", subjectIds: [], teaching: false },
  ],
  rooms: [{ id: "lab", name: "Lab 1" }],
  plans: [{ sectionId: "6b", subjectId: "sci", staffId: "anita" }],
};

const sheet = (name: string, rows: string[][]) => ({ name, rows });

describe("splitCell", () => {
  it("accepts slashes, pipes, new lines and spaced dashes", () => {
    expect(splitCell("Maths / Rahul Sharma / Lab 1")).toEqual(["Maths", "Rahul Sharma", "Lab 1"]);
    expect(splitCell("Maths|Rahul")).toEqual(["Maths", "Rahul"]);
    expect(splitCell("Maths - Rahul Sharma")).toEqual(["Maths", "Rahul Sharma"]);
    expect(splitCell("Maths\nRahul")).toEqual(["Maths", "Rahul"]);
  });
});

describe("parseTimetableSheets", () => {
  it("reads a section grid: names, codes, employee IDs, rooms, breaks", () => {
    const { sections, problems } = parseTimetableSheets(
      [
        sheet("Class 6-A", [
          ["Class 6-A", "Monday", "Tuesday"],
          ["P1 08:00–08:40", "Maths / Rahul Sharma", "ENG / EMP002"],
          ["Lunch 08:40–09:00", "(break)", "(break)"],
          ["P2 09:00–09:40", "Science / Anita Desai (EMP003) / Lab 1", ""],
        ]),
      ],
      refs
    );
    expect(problems).toEqual([]);
    expect(sections).toEqual([
      {
        sectionId: "6a",
        sheet: "Class 6-A",
        slots: [
          { day: 1, periodId: "p1", subjectId: "maths", staffId: "rahul", roomId: null, cell: "B2" },
          { day: 2, periodId: "p1", subjectId: "eng", staffId: "priya", roomId: null, cell: "C2" },
          { day: 1, periodId: "p2", subjectId: "sci", staffId: "anita", roomId: "lab", cell: "B4" },
        ],
      },
    ]);
  });

  it("fills the teacher from the plan, or the only teacher of the subject", () => {
    const { sections, problems } = parseTimetableSheets(
      [sheet("6B", [["", "Mon", "Tue"], ["P1", "Maths", "Science"]])],
      refs
    );
    expect(problems).toEqual([]);
    expect(sections[0].slots.map((s) => s.staffId)).toEqual(["rahul", "anita"]);
  });

  it("explains every cell it can't use", () => {
    const { sections, problems } = parseTimetableSheets(
      [
        sheet("Class 6-A", [
          ["Class 6-A", "Monday", "Tuesday"],
          ["P1", "Dance / Rahul Sharma", "Maths / Rahul Sharma"],
          ["P2", "Science", "Science / Anita Desai"],
          ["P9", "Maths / Rahul Sharma", ""],
        ]),
        sheet("Class 6-B", [
          ["Class 6-B", "Monday", "Tuesday"],
          ["P1", "Maths / Nobody", "Maths / Rahul Sharma"],
          ["P2", "English / Ramesh Kumar", ""],
        ]),
        sheet("Notes", [["Fill one sheet per section"]]),
      ],
      refs
    );
    expect(sections.map((s) => s.slots.length)).toEqual([1, 0]);
    expect(problems.map((p) => `${p.sheet} ${p.cell ?? "-"}: ${p.message}`)).toEqual([
      'Class 6-A B2: Unknown subject "Dance".',
      'Class 6-A B3: No teacher for Science. Write it as "Science / Teacher name".',
      'Class 6-A C3: More than one teacher is called "Anita Desai". Add the employee ID, e.g. "Anita Desai (EMP003)".',
      'Class 6-A A4: Unknown period "P9". Use the period names from the template.',
      'Class 6-B B2: Unknown teacher "Nobody".',
      "Class 6-B C2: Rahul Sharma is also with Class 6-A at this time.",
      "Class 6-B B3: Ramesh Kumar isn't a teacher. Add subjects to their profile first.",
      "Notes -: Skipped: no row of day names (Monday, Tuesday, …) found.",
    ]);
  });

  it("skips a sheet it can't match to a section", () => {
    const { problems } = parseTimetableSheets([sheet("Sheet1", [["", "Monday", "Tuesday"], ["P1", "Maths", ""]])], refs);
    expect(problems[0]).toMatchObject({ sheet: "Sheet1", level: "error" });
  });
});

describe("export → import round trip", () => {
  it("reads back exactly what was exported", async () => {
    const slots = [
      { sectionId: "6a", day: 1, periodId: "p1", subjectId: "maths", staffId: "rahul", roomId: null },
      { sectionId: "6a", day: 2, periodId: "p2", subjectId: "sci", staffId: "anita2", roomId: "lab" },
      { sectionId: "6b", day: 1, periodId: "p2", subjectId: "eng", staffId: "priya", roomId: null },
    ];
    const bytes = buildWorkbook(buildTimetableSheets(refs, slots));
    const { sections, problems } = parseTimetableSheets(await readXlsxSheets(bytes), refs);

    expect(problems).toEqual([]);
    const back = sections.flatMap((s) => s.slots.map((x) => ({ sectionId: s.sectionId, day: x.day, periodId: x.periodId, subjectId: x.subjectId, staffId: x.staffId, roomId: x.roomId })));
    expect(back).toEqual(expect.arrayContaining(slots));
    expect(back).toHaveLength(3);
  });
});
