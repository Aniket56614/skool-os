import { describe, expect, it } from "vitest";
import { isBlankAttendanceCell, parseAmount, parseAttendanceStatus, parseImportDate, parsePaymentMode, toCsv } from "./import";

describe("parseImportDate", () => {
  it.each([
    ["2026-04-01", "2026-04-01"],
    ["01-04-2026", "2026-04-01"],
    ["01/04/2026", "2026-04-01"],
    ["1/4/2026", "2026-04-01"],
    [" 2026.4.1 ", "2026-04-01"],
  ])("reads %s as %s (day before month)", (input, iso) => {
    expect(parseImportDate(input)?.toISOString()).toBe(`${iso}T00:00:00.000Z`);
  });

  it.each(["31-02-2026", "2026-13-01", "29-02-2025", "", "yesterday", "2026/04", undefined, null])("rejects %s", (input) => {
    expect(parseImportDate(input)).toBeNull();
  });

  it("accepts a real leap day", () => {
    expect(parseImportDate("29-02-2028")?.toISOString()).toBe("2028-02-29T00:00:00.000Z");
  });
});

describe("parseAttendanceStatus", () => {
  it.each([
    ["P", "PRESENT"],
    ["present", "PRESENT"],
    ["A", "ABSENT"],
    ["LT", "LATE"],
    ["hd", "HALF_DAY"],
    ["Half Day", "HALF_DAY"],
    ["half-day", "HALF_DAY"],
    ["LV", "LEAVE"],
  ])("maps %s to %s", (input, status) => {
    expect(parseAttendanceStatus(input)).toBe(status);
  });

  it("rejects the ambiguous bare L (Late or Leave?) and unknown codes", () => {
    expect(parseAttendanceStatus("L")).toBeNull();
    expect(parseAttendanceStatus("X")).toBeNull();
  });

  it("treats blank and dash cells as nothing recorded", () => {
    expect(isBlankAttendanceCell("")).toBe(true);
    expect(isBlankAttendanceCell(" - ")).toBe(true);
    expect(isBlankAttendanceCell(undefined)).toBe(true);
    expect(isBlankAttendanceCell("A")).toBe(false);
  });
});

describe("parseAmount", () => {
  it.each([
    ["12500", 12500],
    ["12,500", 12500],
    ["₹ 12,500.50", 12500.5],
    ["1,00,000", 100000],
    ["99.999", 100],
  ])("parses %s as %s", (input, amount) => {
    expect(parseAmount(input)).toBe(amount);
  });

  it.each(["", "   ", "0", "-500", "abc", "12.5.0", undefined])("rejects %s", (input) => {
    expect(parseAmount(input)).toBeNull();
  });
});

describe("parsePaymentMode", () => {
  it("defaults a blank mode to cash", () => {
    expect(parsePaymentMode("")).toBe("CASH");
    expect(parsePaymentMode(undefined)).toBe("CASH");
  });

  it.each([
    ["neft", "BANK_TRANSFER"],
    ["Bank Transfer", "BANK_TRANSFER"],
    ["DD", "CHEQUE"],
    ["check", "CHEQUE"],
    ["upi", "UPI"],
    ["online", "ONLINE_GATEWAY"],
  ])("maps %s to %s", (input, mode) => {
    expect(parsePaymentMode(input)).toBe(mode);
  });

  it("rejects unknown modes rather than guessing", () => {
    expect(parsePaymentMode("barter")).toBeNull();
  });
});

describe("toCsv", () => {
  it("quotes cells containing commas, quotes or newlines", () => {
    expect(toCsv([["a", "b,c", 'say "hi"', "x\ny", 5]])).toBe('a,"b,c","say ""hi""","x\ny",5\n');
  });

  it("stops text cells from running as spreadsheet formulas", () => {
    expect(toCsv([['=HYPERLINK("http://x")', "+91 98765", "-2", "@SUM(A1)", "\tx", "Green Valley"]])).toBe(
      `"'=HYPERLINK(""http://x"")",'+91 98765,'-2,'@SUM(A1),'\tx,Green Valley\n`
    );
  });

  it("leaves numbers alone, negative ones included", () => {
    expect(toCsv([[-500, 0, 12.5]])).toBe("-500,0,12.5\n");
  });
});
