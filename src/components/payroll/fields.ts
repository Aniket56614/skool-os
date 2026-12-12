import type { FormField } from "@/components/transport/form-dialog";
import type { SalaryStructure } from "@prisma/client";
import { monthLabel } from "@/lib/payroll";

export const salaryFields: FormField[] = [
  { name: "basic", label: "Basic pay (₹ / month)", type: "number", required: true },
  { name: "da", label: "Dearness allowance (DA)", type: "number" },
  { name: "hra", label: "House rent allowance (HRA)", type: "number" },
  { name: "conveyance", label: "Conveyance", type: "number" },
  { name: "otherAllowance", label: "Other allowance", type: "number" },
  { name: "pf", label: "Provident fund (PF)", type: "number", hint: "Employee share, deducted monthly." },
  { name: "esi", label: "ESI", type: "number" },
  { name: "professionalTax", label: "Professional tax", type: "number" },
  { name: "tds", label: "Income tax (TDS)", type: "number" },
  { name: "otherDeduction", label: "Other deduction", type: "number", hint: "e.g. a monthly loan or advance recovery." },
  { name: "bankName", label: "Bank name", type: "text" },
  { name: "bankAccount", label: "Account number", type: "text" },
  { name: "ifsc", label: "IFSC", type: "text", placeholder: "e.g. SBIN0001234" },
  { name: "pan", label: "PAN", type: "text", placeholder: "e.g. ABCDE1234F" },
  { name: "upiId", label: "UPI ID", type: "text", placeholder: "e.g. name@okhdfcbank" },
  {
    name: "payoutMethod",
    label: "Send salary to",
    type: "select",
    options: [
      { value: "BANK", label: "Bank account (IMPS / NEFT)" },
      { value: "UPI", label: "UPI ID" },
    ],
    hint: "Used when salaries are sent online. Changing it is flagged to whoever sends salaries next.",
  },
];

export function salaryInitial(s: SalaryStructure | null): Record<string, string> {
  if (!s) return {};
  const str = (v: unknown) => (v === null || v === undefined ? "" : String(Number(v)));
  return {
    basic: str(s.basic),
    da: str(s.da),
    hra: str(s.hra),
    conveyance: str(s.conveyance),
    otherAllowance: str(s.otherAllowance),
    pf: str(s.pf),
    esi: str(s.esi),
    professionalTax: str(s.professionalTax),
    tds: str(s.tds),
    otherDeduction: str(s.otherDeduction),
    bankName: s.bankName ?? "",
    bankAccount: s.bankAccount ?? "",
    ifsc: s.ifsc ?? "",
    pan: s.pan ?? "",
    upiId: s.upiId ?? "",
    payoutMethod: s.payoutMethod,
  };
}

/** The last twelve months and the next one, newest first, as "yyyy-mm" options. */
export function monthOptions(now = new Date()) {
  const out: { value: string; label: string }[] = [];
  for (let i = -1; i < 12; i++) {
    const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() - i, 1));
    out.push({ value: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`, label: monthLabel(d.getUTCFullYear(), d.getUTCMonth() + 1) });
  }
  return out;
}

export const adjustFields: FormField[] = [
  { name: "lopDays", label: "Loss-of-pay days", type: "number", required: true, hint: "Calculated from days before joining, unpaid leave and absences. Half days allowed." },
  { name: "bonus", label: "Bonus / arrears (₹)", type: "number" },
  { name: "otherDeduction", label: "Other deduction (₹)", type: "number", hint: "Replaces the usual amount for this month only." },
  { name: "note", label: "Note on the slip", type: "textarea" },
];

export const markPaidFields: FormField[] = [{ name: "paidOn", label: "Paid on", type: "date", required: true }];
