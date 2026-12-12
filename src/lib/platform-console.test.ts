import { describe, expect, it } from "vitest";
import { invoiceTax, invoiceTotal } from "@/lib/invoice-tax";
import { planChangeEvents, type PlanState } from "@/lib/plan-events";
import { parseCsv } from "@/lib/school-archive";
import { limitsNearlyFull } from "@/lib/platform-insights";
import { fromIstInput, istInputValue } from "@/lib/ist";

const seller = { gstin: "29ABCDE1234F1Z5", state: "Karnataka" };

describe("invoice GST", () => {
  it("splits CGST and SGST within the seller's state", () => {
    const t = invoiceTax(10_000, 18, seller, { gstin: "29PQRSX6789K1Z2", state: "Karnataka" });
    expect(t).toMatchObject({ split: "intra", cgst: 900, sgst: 900, igst: 0, total: 11_800 });
  });

  it("charges IGST to another state, by GSTIN state code first", () => {
    expect(invoiceTax(10_000, 18, seller, { gstin: "27PQRSX6789K1Z2", state: "Karnataka" })).toMatchObject({ split: "inter", igst: 1800, total: 11_800 });
    expect(invoiceTax(10_000, 18, { state: "Karnataka" }, { state: "maharashtra" })).toMatchObject({ split: "inter" });
  });

  it("adds nothing when no rate is set", () => {
    expect(invoiceTax(2999, 0, seller, {})).toMatchObject({ split: "none", total: 2999 });
    expect(invoiceTotal({ amount: 2999, gstRate: 0 })).toBe(2999);
  });

  it("keeps the halves adding up to the tax on odd paise", () => {
    const t = invoiceTax(999.99, 18, seller, { state: "Karnataka" });
    expect(t.cgst + t.sgst).toBeCloseTo(t.total - t.taxable, 2);
    expect(invoiceTotal({ amount: 999.99, gstRate: 18 })).toBe(t.total);
  });
});

const base: PlanState = { id: "s1", name: "Green Valley", plan: "STANDARD", planIsTrial: true, planExpiresAt: new Date("2026-11-01T00:00:00Z"), isActive: true };

describe("plan history events", () => {
  it("records a trial being paid for as a conversion, not also an end-date change", () => {
    const kinds = planChangeEvents(base, { ...base, planIsTrial: false, planExpiresAt: new Date("2027-11-01T00:00:00Z") }).map((e) => e.kind);
    expect(kinds).toEqual(["CONVERTED"]);
  });

  it("records an upgrade and a deactivation from one save", () => {
    const events = planChangeEvents({ ...base, planIsTrial: false }, { ...base, planIsTrial: false, plan: "ADVANCED", isActive: false });
    expect(events.map((e) => e.kind)).toEqual(["PLAN_CHANGED", "DEACTIVATED"]);
    expect(events[0]).toMatchObject({ fromPlan: "STANDARD", toPlan: "ADVANCED" });
  });

  it("records nothing when nothing changed", () => {
    expect(planChangeEvents(base, { ...base })).toEqual([]);
  });
});

describe("export CSV", () => {
  it("reads quoted cells with commas, quotes and line breaks", () => {
    expect(parseCsv('id,body\r\na,"one, ""two""\r\nthree"\r\nb,\r\n')).toEqual([
      ["id", "body"],
      ["a", 'one, "two"\r\nthree'],
      ["b", ""],
    ]);
  });
});

describe("plan limits", () => {
  it("flags limits at 90% or more, fullest first", () => {
    const school = { plan: "BASIC" as const, planExpiresAt: null, extraModules: [], disabledModules: [], maxStudents: 100, maxStaff: 10, maxStorageMb: 1000 };
    const rows = limitsNearlyFull(school, { students: 95, staff: 10, storageBytes: 100 * 1024 * 1024 });
    expect(rows.map((r) => [r.kind, r.pct])).toEqual([
      ["staff", 100],
      ["students", 95],
    ]);
  });
});

describe("Indian time inputs", () => {
  it("round-trips a datetime-local value as IST", () => {
    const d = fromIstInput("2026-10-16T15:30")!;
    expect(d.toISOString()).toBe("2026-10-16T10:00:00.000Z");
    expect(istInputValue(d)).toBe("2026-10-16T15:30");
  });
});
