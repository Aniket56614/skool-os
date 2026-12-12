import { describe, expect, it } from "vitest";
import type { UserRole } from "@prisma/client";
import { roleCan } from "./rbac";
import { fundAccountKey, mapPayoutStatus, payoutTarget } from "./payroll-payouts";
import { payoutMode } from "./payments/razorpayx";
import { salaryStructureSchema } from "./validations/payroll";

describe("who can send salaries", () => {
  it("is the school admin, principal and vice principal only", () => {
    const roles: UserRole[] = ["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL", "VICE_PRINCIPAL", "ACADEMIC_COORDINATOR", "HR_ADMIN", "ACCOUNTANT", "TEACHER", "PARENT", "STUDENT", "TRANSPORT_MANAGER", "DRIVER", "LIBRARIAN", "LAB_ASSISTANT"];
    expect(roles.filter((r) => roleCan(r, "payroll.payout"))).toEqual(["SCHOOL_ADMIN", "PRINCIPAL", "VICE_PRINCIPAL"]);
  });

  it("leaves HR running payroll without moving money", () => {
    expect(roleCan("HR_ADMIN", "payroll.manage")).toBe(true);
    expect(roleCan("HR_ADMIN", "payroll.payout")).toBe(false);
  });
});

describe("payoutTarget", () => {
  const bank = { payoutMethod: "BANK" as const, bankAccount: "123456781234", ifsc: "SBIN0001234", upiId: null };

  it("sends to the bank account, masked for display", () => {
    const t = payoutTarget(bank, "Asha Rao");
    expect(t).toMatchObject({ ok: true, destination: "A/c ••••1234 · SBIN0001234", to: { method: "BANK", accountNumber: "123456781234" } });
  });

  it("sends to the UPI ID when chosen", () => {
    expect(payoutTarget({ ...bank, payoutMethod: "UPI", upiId: "asha@okhdfcbank" }, "Asha Rao")).toMatchObject({ ok: true, to: { method: "UPI", vpa: "asha@okhdfcbank" } });
  });

  it("skips staff with no usable details", () => {
    expect(payoutTarget(null, "x")).toEqual({ ok: false, reason: "No salary record" });
    expect(payoutTarget({ ...bank, ifsc: null }, "x")).toEqual({ ok: false, reason: "No bank account / IFSC" });
    expect(payoutTarget({ ...bank, payoutMethod: "UPI" }, "x")).toEqual({ ok: false, reason: "No UPI ID" });
  });
});

describe("fund accounts", () => {
  it("are remade when the account, the details or the method change", () => {
    const a = fundAccountKey("rzp_live_A", { method: "BANK", name: "x", accountNumber: "1", ifsc: "SBIN0001234" });
    expect(fundAccountKey("rzp_live_A", { method: "BANK", name: "y", accountNumber: "1", ifsc: "SBIN0001234" })).toBe(a);
    expect(fundAccountKey("rzp_live_B", { method: "BANK", name: "x", accountNumber: "1", ifsc: "SBIN0001234" })).not.toBe(a);
    expect(fundAccountKey("rzp_live_A", { method: "BANK", name: "x", accountNumber: "2", ifsc: "SBIN0001234" })).not.toBe(a);
    expect(fundAccountKey("rzp_live_A", { method: "UPI", name: "x", vpa: "A@okicici" })).toBe(fundAccountKey("rzp_live_A", { method: "UPI", name: "x", vpa: "a@okicici" }));
  });
});

describe("payout modes and statuses", () => {
  it("uses IMPS up to ₹5 lakh, NEFT above, UPI for UPI IDs", () => {
    expect(payoutMode("BANK", 45_000)).toBe("IMPS");
    expect(payoutMode("BANK", 500_001)).toBe("NEFT");
    expect(payoutMode("UPI", 45_000)).toBe("UPI");
  });

  it("maps RazorpayX statuses", () => {
    expect(mapPayoutStatus("processed")).toBe("PROCESSED");
    expect(mapPayoutStatus("reversed")).toBe("REVERSED");
    expect(mapPayoutStatus("queued")).toBe("QUEUED");
  });
});

describe("salary record payment details", () => {
  const base = { basic: "30000" };
  it("defaults to bank transfer", () => {
    const r = salaryStructureSchema.safeParse({ ...base, payoutMethod: "" });
    expect(r.success && r.data.payoutMethod).toBe("BANK");
  });
  it("needs a valid UPI ID to pay by UPI", () => {
    expect(salaryStructureSchema.safeParse({ ...base, payoutMethod: "UPI" }).success).toBe(false);
    expect(salaryStructureSchema.safeParse({ ...base, payoutMethod: "UPI", upiId: "not-a-upi" }).success).toBe(false);
    expect(salaryStructureSchema.safeParse({ ...base, payoutMethod: "UPI", upiId: "asha.rao@okhdfcbank" }).success).toBe(true);
  });
});
