/* eslint-disable @next/next/no-img-element -- school logos come from the upload CDN */
import Link from "next/link";
import type { Payslip, PayrollRun, SalaryStructure, School, Staff } from "@prisma/client";
import { DEDUCTION_FIELDS, EARNING_FIELDS, lopBreakdown, monthLabel, rupeesInWords } from "@/lib/payroll";
import { cn } from "@/lib/utils";

export type PayslipData = Payslip & {
  run: Pick<PayrollRun, "year" | "month" | "status" | "paidOn">;
  staff: Pick<Staff, "firstName" | "lastName" | "employeeId" | "designation" | "joiningDate"> & {
    department: { name: string } | null;
    salaryStructure: Pick<SalaryStructure, "bankName" | "bankAccount" | "ifsc" | "pan"> | null;
  };
};

export const payslipInclude = {
  run: { select: { year: true, month: true, status: true, paidOn: true } },
  staff: {
    select: {
      firstName: true,
      lastName: true,
      employeeId: true,
      designation: true,
      joiningDate: true,
      department: { select: { name: true } },
      salaryStructure: { select: { bankName: true, bankAccount: true, ifsc: true, pan: true } },
    },
  },
} as const;

export const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const masked = (acct: string | null | undefined) => (acct ? `XXXX${acct.slice(-4)}` : "—");
const days = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** One printable pay slip. Paper-white on screen too, so the preview matches the print. */
export function PayslipDocument({ slip, school }: { slip: PayslipData; school: Pick<School, "name" | "logoUrl" | "address" | "city" | "state" | "pincode"> }) {
  const n = (k: keyof Payslip) => Number(slip[k] as unknown as number);
  const earnings = [...EARNING_FIELDS.map((f) => ({ label: f.label, amount: n(f.key) })), { label: "Bonus / arrears", amount: n("bonus") }].filter((r) => r.amount > 0 || r.label === "Basic pay");
  const deductions = [
    ...DEDUCTION_FIELDS.map((f) => ({ label: f.label, amount: n(f.key) })),
    { label: `Loss of pay (${days(n("lopDays"))} day${n("lopDays") === 1 ? "" : "s"})`, amount: n("lopDeduction") },
  ].filter((r) => r.amount > 0);
  const rows = Math.max(earnings.length, deductions.length);
  const address = [school.address, school.city, school.state, school.pincode].filter(Boolean).join(", ");
  const bank = slip.staff.salaryStructure;
  const why = lopBreakdown({ preJoiningDays: n("preJoiningDays"), unpaidLeaveDays: n("unpaidLeaveDays"), absentDays: n("absentDays"), lopDays: n("lopDays") });

  return (
    <article className="payslip mx-auto max-w-[210mm] bg-white p-[8mm] text-[0.8125rem] text-neutral-900 shadow-sm ring-1 ring-black/10 print:p-0 print:shadow-none print:ring-0">
      <header className="flex items-center gap-4 border-b-2 border-neutral-800 pb-3">
        {school.logoUrl ? <img src={school.logoUrl} alt="" className="size-14 shrink-0 object-contain" /> : null}
        <div className="flex-1">
          <p className="text-lg leading-tight font-bold">{school.name}</p>
          {address ? <p className="text-xs text-neutral-600">{address}</p> : null}
        </div>
        <div className="text-right">
          <p className="text-xs tracking-wider text-neutral-600 uppercase">Pay slip</p>
          <p className="font-semibold">{monthLabel(slip.run.year, slip.run.month)}</p>
        </div>
      </header>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 border-b border-neutral-300 py-3 sm:grid-cols-3">
        <Fact label="Employee" value={`${slip.staff.firstName} ${slip.staff.lastName}`} />
        <Fact label="Employee ID" value={slip.staff.employeeId} />
        <Fact label="Designation" value={slip.staff.designation} />
        <Fact label="Department" value={slip.staff.department?.name ?? "—"} />
        <Fact label="Date of joining" value={slip.staff.joiningDate.toLocaleDateString("en-IN", { timeZone: "UTC" })} />
        <Fact label="PAN" value={bank?.pan ?? "—"} />
        <Fact label="Bank" value={bank?.bankName ?? "—"} />
        <Fact label="Account" value={masked(bank?.bankAccount)} />
        <Fact label="Working days / paid days" value={`${slip.workingDays} / ${days(slip.workingDays - n("lopDays"))}`} />
      </dl>

      <table className="mt-3 w-full border-collapse border border-neutral-400 text-[0.8125rem]">
        <thead>
          <tr className="bg-neutral-100">
            <th className="border border-neutral-400 px-2 py-1.5 text-left font-semibold">Earnings</th>
            <th className="border border-neutral-400 px-2 py-1.5 text-right font-semibold">Amount</th>
            <th className="border border-neutral-400 px-2 py-1.5 text-left font-semibold">Deductions</th>
            <th className="border border-neutral-400 px-2 py-1.5 text-right font-semibold">Amount</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, i) => (
            <tr key={i}>
              <td className="border-x border-neutral-400 px-2 py-1">{earnings[i]?.label ?? ""}</td>
              <td className="border-x border-neutral-400 px-2 py-1 text-right tabular-nums">{earnings[i] ? inr(earnings[i].amount) : ""}</td>
              <td className="border-x border-neutral-400 px-2 py-1">{deductions[i]?.label ?? ""}</td>
              <td className="border-x border-neutral-400 px-2 py-1 text-right tabular-nums">{deductions[i] ? inr(deductions[i].amount) : ""}</td>
            </tr>
          ))}
          <tr className="bg-neutral-100 font-semibold">
            <td className="border border-neutral-400 px-2 py-1.5">Gross earnings</td>
            <td className="border border-neutral-400 px-2 py-1.5 text-right tabular-nums">{inr(n("grossEarnings"))}</td>
            <td className="border border-neutral-400 px-2 py-1.5">Total deductions</td>
            <td className="border border-neutral-400 px-2 py-1.5 text-right tabular-nums">{inr(n("totalDeductions"))}</td>
          </tr>
        </tbody>
      </table>

      <div className="mt-3 flex flex-wrap items-end justify-between gap-3 border border-neutral-800 px-3 py-2.5">
        <div>
          <p className="text-xs tracking-wider text-neutral-600 uppercase">Net pay</p>
          <p className="text-xs text-neutral-700">{rupeesInWords(n("netPay"))}</p>
        </div>
        <p className="text-xl font-bold tabular-nums">{inr(n("netPay"))}</p>
      </div>

      {n("lopDays") > 0 ? (
        <p className="mt-2 text-xs text-neutral-600">
          Loss of pay: {why.parts.length ? why.parts.join(", ") : "none calculated"}
          {why.adjusted ? `, adjusted to ${days(n("lopDays"))} day(s)` : ""}.
        </p>
      ) : null}
      {slip.note ? <p className="mt-1 text-xs text-neutral-600">Note: {slip.note}</p> : null}

      <p className="mt-6 text-center text-[0.6875rem] text-neutral-500">
        {slip.run.paidOn ? `Paid on ${slip.run.paidOn.toLocaleDateString("en-IN", { timeZone: "UTC" })}. ` : ""}This is a computer-generated pay slip and does not need a signature.
      </p>
    </article>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[0.6875rem] text-neutral-500">{label}</dt>
      <dd className="truncate font-medium">{value}</dd>
    </div>
  );
}

export function PayslipPrintStyles() {
  return (
    <style>{`
      @media print {
        @page { size: A4; margin: 12mm; }
        body * { visibility: hidden; }
        #payslips-print, #payslips-print * { visibility: visible; }
        #payslips-print { position: absolute; left: 0; top: 0; width: 100%; }
        html, body { background: #fff !important; }
        .payslip { break-after: page; max-width: none; }
        .payslip:last-child { break-after: auto; }
      }
    `}</style>
  );
}

const TABS = [
  { key: "runs", label: "Payroll", href: "/payroll" },
  { key: "salaries", label: "Salaries", href: "/payroll/salaries" },
] as const;

export function PayrollTabs({ active }: { active: (typeof TABS)[number]["key"] }) {
  return (
    <nav className="mb-6 flex flex-wrap gap-1 border-b">
      {TABS.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          className={cn(
            "-mb-px border-b-2 px-4 py-2 text-sm font-medium transition-colors",
            active === t.key ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
