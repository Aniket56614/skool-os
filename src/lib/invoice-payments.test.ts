import { describe, expect, it } from "vitest";
import { manualPayDetails } from "./invoice-pay-details";
import { invoicePeriodEnds } from "./invoice-payments";
import { invoicePaymentOpen } from "./payments/platform-gateway";

describe("invoice payment details", () => {
  const none = { bankAccountName: null, bankName: null, bankAccountNumber: null, bankIfsc: null, upiId: null };

  it("shows nothing until bank or UPI details are saved", () => {
    expect(manualPayDetails(none)).toEqual([]);
  });

  it("lists the bank account, then UPI", () => {
    const rows = manualPayDetails({ bankAccountName: "Skool OS Pvt Ltd", bankName: "HDFC Bank", bankAccountNumber: "50100123456789", bankIfsc: "HDFC0001234", upiId: "skoolos@hdfcbank" });
    expect(rows.map((r) => r.label)).toEqual(["Account name", "Bank", "Account number", "IFSC", "UPI ID"]);
  });

  it("offers UPI alone, and never half a bank account", () => {
    expect(manualPayDetails({ ...none, bankAccountNumber: "50100123456789", upiId: "skoolos@hdfcbank" })).toEqual([{ label: "UPI ID", value: "skoolos@hdfcbank" }]);
  });
});

describe("who sees Pay online", () => {
  it("is everyone with live keys switched on", () => {
    expect(invoicePaymentOpen({ enabled: true, testMode: false }, { impersonatorId: null })).toBe(true);
    expect(invoicePaymentOpen({ enabled: false, testMode: false }, { impersonatorId: null })).toBe(false);
    expect(invoicePaymentOpen(null, { impersonatorId: "sa" })).toBe(false);
  });

  it("with test keys, only a Super Admin viewing the school (no free renewals with test money)", () => {
    expect(invoicePaymentOpen({ enabled: true, testMode: true }, { impersonatorId: null })).toBe(false);
    expect(invoicePaymentOpen({ enabled: true, testMode: true }, { impersonatorId: "sa" })).toBe(true);
  });
});

describe("invoicePeriodEnds", () => {
  it("runs to the end of the period's last day, Indian time", () => {
    expect(invoicePeriodEnds({ periodEnd: new Date("2027-03-31T00:00:00.000Z") }).toISOString()).toBe("2027-03-31T18:29:59.999Z");
  });
});
