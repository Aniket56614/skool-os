import Link from "next/link";
import { ChevronRight, Receipt } from "lucide-react";
import { cn } from "@/lib/utils";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatINR } from "@/components/fees/fee-overview";

export type StudentFeeSummaryData = {
  student: { id: string; name: string; className: string };
  total: number;
  paid: number;
  pending: number;
  nextDueDate: string | null;
  receipts: { id: string; receiptNumber: string; issuedAt: string; amount: number }[];
};

/**
 * Read-only summary of one student's fees — total / paid / pending / next
 * due date plus their receipts. Shared by the PARENT (one card per child)
 * and STUDENT (a single card for themselves) branches of the /fees page so
 * neither duplicates this markup.
 */
export function StudentFeeSummaryCard({ data }: { data: StudentFeeSummaryData }) {
  const paidPct = data.total > 0 ? Math.min(100, (data.paid / data.total) * 100) : 0;
  const figures = [
    { label: "Total fees", value: formatINR(data.total) },
    { label: "Paid", value: formatINR(data.paid), className: "text-emerald" },
    { label: "Pending", value: formatINR(data.pending), className: data.pending > 0 ? "text-amber" : undefined },
    { label: "Next due", value: data.nextDueDate ?? "—" },
  ];

  return (
    <section className="surface overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-4 md:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <PersonAvatar name={data.student.name} />
          <div className="min-w-0">
            <h2 className="truncate text-heading">{data.student.name}</h2>
            <p className="text-caption">{data.student.className}</p>
          </div>
        </div>
        {data.total > 0 ? (
          data.pending > 0 ? (
            <StatusBadge status="PENDING" label={`${formatINR(data.pending)} due`} />
          ) : (
            <StatusBadge status="PAID" label="Paid up" />
          )
        ) : null}
      </div>

      <div className="p-4 md:p-5">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
          {figures.map((f) => (
            <div key={f.label} className="min-w-0">
              <dt className="text-[0.8125rem] text-muted-foreground">{f.label}</dt>
              <dd className={cn("text-metric mt-1 truncate text-xl text-foreground", f.className)}>{f.value}</dd>
            </div>
          ))}
        </dl>
        <div
          className="mt-4 h-1.5 overflow-hidden rounded-full bg-muted"
          role="img"
          aria-label={`${paidPct.toFixed(0)} percent paid`}
        >
          <div className="h-full rounded-full bg-emerald" style={{ width: `${paidPct}%` }} />
        </div>
      </div>

      <div className="border-t">
        <p className="text-label px-4 pt-4 pb-2 md:px-5">Receipts</p>
        {data.receipts.length === 0 ? (
          <p className="px-4 pb-4 text-sm text-muted-foreground md:px-5">No receipts yet.</p>
        ) : (
          <ul className="divide-y">
            {data.receipts.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/fees/receipts/${r.id}`}
                  className="group flex items-center gap-3 px-4 py-3 text-sm transition-colors hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none md:px-5"
                >
                  <Receipt className="size-4 shrink-0 text-subtle-foreground" strokeWidth={1.75} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-foreground">{r.receiptNumber}</span>
                    <span className="block text-xs text-muted-foreground">{r.issuedAt}</span>
                  </span>
                  <span className="font-medium text-foreground tabular-nums">{formatINR(r.amount)}</span>
                  <ChevronRight className="size-4 text-subtle-foreground transition-transform group-hover:translate-x-0.5" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
