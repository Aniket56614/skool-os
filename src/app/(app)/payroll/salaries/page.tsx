import type { Prisma } from "@prisma/client";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { computePay } from "@/lib/payroll";
import { deleteSalaryStructure, saveSalaryStructure } from "@/actions/payroll";
import { ConfirmActionButton } from "@/components/transport/confirm-action-button";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormDialog } from "@/components/transport/form-dialog";
import { LibrarySearch } from "@/components/library/library-search";
import { PayrollTabs, inr } from "@/components/payroll/payslip";
import { salaryFields, salaryInitial } from "@/components/payroll/fields";
import { Banknote, Users } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function SalariesPage({ searchParams }: PageProps<"/payroll/salaries">) {
  const session = await requirePermission("payroll.manage");
  const schoolId = session.schoolId;
  if (!schoolId) return null;

  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const show = sp.show === "missing" ? "missing" : sp.show === "set" ? "set" : "all";

  const where: Prisma.StaffWhereInput = {
    schoolId,
    employmentStatus: "ACTIVE",
    ...(show === "missing" ? { salaryStructure: { is: null } } : show === "set" ? { salaryStructure: { isNot: null } } : {}),
    ...(q
      ? {
          OR: [
            { firstName: { contains: q, mode: "insensitive" } },
            { lastName: { contains: q, mode: "insensitive" } },
            { employeeId: { contains: q, mode: "insensitive" } },
            { designation: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const staff = await prisma.staff.findMany({
    where,
    include: { salaryStructure: true, department: { select: { name: true } } },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    take: 300,
  });

  return (
    <div>
      <PageHeader title="Payroll" description="Each active staff member's monthly salary and deductions." icon={Banknote} />
      <PayrollTabs active="salaries" />

      <LibrarySearch
        placeholder="Search name, employee ID or designation"
        filters={[
          {
            key: "show",
            label: "Show",
            options: [
              { value: "all", label: "Everyone" },
              { value: "missing", label: "Salary not set" },
              { value: "set", label: "Salary set" },
            ],
          },
        ]}
      />

      {staff.length === 0 ? (
        <EmptyState icon={Users} title={q || show !== "all" ? "No matching staff" : "No active staff"} description="Add staff under Staff first; their salaries are set here." />
      ) : (
        <div className="surface overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Staff member</TableHead>
                <TableHead className="text-right max-sm:hidden">Gross</TableHead>
                <TableHead className="text-right max-sm:hidden">Deductions</TableHead>
                <TableHead className="text-right">Net / month</TableHead>
                <TableHead className="w-20 text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {staff.map((m) => {
                const s = m.salaryStructure;
                const pay = s
                  ? computePay(
                      {
                        basic: Number(s.basic),
                        da: Number(s.da),
                        hra: Number(s.hra),
                        conveyance: Number(s.conveyance),
                        otherAllowance: Number(s.otherAllowance),
                        pf: Number(s.pf),
                        esi: Number(s.esi),
                        professionalTax: Number(s.professionalTax),
                        tds: Number(s.tds),
                        otherDeduction: Number(s.otherDeduction),
                      },
                      { workingDays: 1, lopDays: 0 }
                    )
                  : null;
                const name = `${m.firstName} ${m.lastName}`;
                return (
                  <TableRow key={m.id}>
                    <TableCell className="font-medium">
                      {name}
                      <span className="block text-xs font-normal text-muted-foreground">
                        {m.employeeId} · {m.designation}
                        {m.department ? ` · ${m.department.name}` : ""}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums max-sm:hidden">{pay ? inr(pay.grossEarnings) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground max-sm:hidden">{pay ? inr(pay.totalDeductions) : "—"}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{pay ? inr(pay.netPay) : <span className="text-sm font-normal text-amber">Not set</span>}</TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      <FormDialog
                        title={`Salary — ${name}`}
                        mode={s ? "edit" : "add"}
                        addLabel="Set"
                        fields={salaryFields}
                        initial={salaryInitial(s)}
                        action={saveSalaryStructure.bind(null, m.id)}
                      />
                      {s ? (
                        <ConfirmActionButton
                          label={`Clear salary for ${name}`}
                          confirmMessage={`Clear ${name}'s salary? They'll be left out of future payroll runs. Payslips already generated are not changed.`}
                          action={deleteSalaryStructure.bind(null, m.id)}
                        />
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
