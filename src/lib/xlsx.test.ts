import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildXlsx } from "./xlsx";

/** Reads the entries of a stored (uncompressed) zip. */
function unzip(bytes: Uint8Array): Record<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder();
  const out: Record<string, string> = {};
  let at = 0;
  while (view.getUint32(at, true) === 0x04034b50) {
    const size = view.getUint32(at + 18, true);
    const nameLen = view.getUint16(at + 26, true);
    const name = dec.decode(bytes.subarray(at + 30, at + 30 + nameLen));
    out[name] = dec.decode(bytes.subarray(at + 30 + nameLen, at + 30 + nameLen + size));
    at += 30 + nameLen + size;
  }
  return out;
}

describe("buildXlsx", () => {
  const bytes = buildXlsx({
    name: "Students",
    header: ["Student", "Admitted", "Roll No.", "Phone", "Note"],
    rows: [
      ["Nikhil Singh", "2026-04-01", 3, "09876543210", "=1+1 & <b>"],
      ["Pihu", null, 4, "", undefined],
    ],
  });
  if (process.env.XLSX_OUT) writeFileSync(process.env.XLSX_OUT, bytes);
  const files = unzip(bytes);
  const sheet = files["xl/worksheets/sheet1.xml"];

  it("packages a workbook", () => {
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining(["[Content_Types].xml", "xl/workbook.xml", "xl/styles.xml", "xl/worksheets/sheet1.xml"])
    );
  });

  it("writes ISO dates as date cells, numbers as numbers and everything else as escaped text", () => {
    expect(sheet).toContain(`<c s="2"><v>46113</v></c>`); // 2026-04-01
    expect(sheet).toContain(`<c><v>3</v></c>`);
    expect(sheet).toContain(">09876543210<");
    expect(sheet).toContain(">=1+1 &amp; &lt;b&gt;<");
    expect(sheet).not.toContain("<f>");
  });

  it("sizes columns and freezes the header", () => {
    expect(sheet).toMatch(/<col min="2" max="2" width="(\d+)"/);
    expect(Number(/<col min="2" max="2" width="(\d+)"/.exec(sheet)![1])).toBeGreaterThanOrEqual(12);
    expect(sheet).toContain(`state="frozen"`);
  });

  it("keeps blank cells in place so columns stay aligned", () => {
    expect(sheet).toContain(`<row><c t="inlineStr"><is><t xml:space="preserve">Pihu</t></is></c><c/><c><v>4</v></c><c/><c/></row>`);
  });
});

describe("readXlsx", () => {
  it("reads back what buildXlsx writes, with dates as YYYY-MM-DD", async () => {
    const { readXlsx } = await import("./read-spreadsheet");
    const grid = await readXlsx(
      buildXlsx({
        name: "Students",
        header: ["Admission Number", "Date of Birth", "Roll", "Guardian Phone", "Note"],
        rows: [
          ["2025001", "2015-06-12", 3, "09876543210", "a & <b>"],
          ["2025002", null, 4, "", "x"],
        ],
      })
    );
    expect(grid).toEqual([
      ["Admission Number", "Date of Birth", "Roll", "Guardian Phone", "Note"],
      ["2025001", "2015-06-12", "3", "09876543210", "a & <b>"],
      ["2025002", "", "4", "", "x"],
    ]);
  });

  it.runIf(!!process.env.XLSX_EXCEL_FILE)("reads a file saved by Excel (deflate + shared strings)", async () => {
    const { readFileSync } = await import("node:fs");
    const { readXlsx } = await import("./read-spreadsheet");
    const grid = await readXlsx(new Uint8Array(readFileSync(process.env.XLSX_EXCEL_FILE!)));
    expect(grid[1][1]).toBe("2026-04-01");
  });
});
