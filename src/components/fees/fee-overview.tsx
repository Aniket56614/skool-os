import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight, CircleCheck, SearchX } from "lucide-react";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/shared/empty-state";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { StatusBadge } from "@/components/shared/status-badge";

/** Full rupee amount in Indian grouping, e.g. ₹32,76,100. */
export function formatINR(value: number) {
  return `₹${Math.round(value).toLocaleString("en-IN")}`;
}

/** Short rupee amount for headline figures, e.g. ₹32.76L, ₹1.2Cr, ₹84.5K. */
export function formatINRCompact(value: number) {
  const abs = Math.abs(value);
  const trim = (n: number) => n.toFixed(2).replace(/\.?0+$/, "");
  if (abs >= 1e7) return `₹${trim(value / 1e7)}Cr`;
  if (abs >= 1e5) return `₹${trim(value / 1e5)}L`;
  if (abs >= 1e3) return `₹${trim(value / 1e3)}K`;
  return formatINR(value);
}

function percent(part: number, whole: number) {
  return whole > 0 ? Math.min(100, Math.max(0, (part / whole) * 100)) : 0;
}

/**
 * Collection overview in one panel: the year's total with a segmented
 * collected / due / overdue bar on the left, today's and this month's
 * collections on the right (stacked under it on phones).
 */
export function FeeCollectionOverview({
  totalPayable,
  collected,
  pending,
  overdue,
  today,
  month,
}: {
  totalPayable: number;
  collected: number;
  pending: number;
  overdue: number;
  today: number;
  month: number;
}) {
  const overdueClamped = Math.min(Math.max(overdue, 0), pending);
  const dueNotOverdue = pending - overdueClamped;
  const collectedPct = percent(collected, totalPayable);

  const segments = [
    { key: "collected", label: "Collected", value: collected, color: "bg-emerald" },
    { key: "due", label: "Due, not overdue", value: dueNotOverdue, color: "bg-amber" },
    { key: "overdue", label: "Overdue", value: overdueClamped, color: "bg-rose" },
  ];

  return (
    <section className="surface mb-6 grid overflow-hidden lg:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div className="min-w-0">
            <p className="text-label">Total payable this year</p>
            <p className="text-metric mt-2 text-4xl text-foreground sm:text-[2.5rem]" title={formatINR(totalPayable)}>
              {formatINRCompact(totalPayable)}
            </p>
          </div>
          <p className="text-sm text-muted-foreground">
            <span className="text-metric text-lg text-emerald">{collectedPct.toFixed(1)}%</span> collected
          </p>
        </div>

        <div
          className="mt-5 flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-muted"
          role="img"
          aria-label={`Collected ${collectedPct.toFixed(1)} percent of total fees`}
        >
          {segments.map((s) =>
            s.value > 0 ? (
              <div key={s.key} className={cn("h-full", s.color)} style={{ width: `${percent(s.value, totalPayable)}%` }} />
            ) : null
          )}
        </div>

        <dl className="mt-5 grid grid-cols-3 gap-3">
          {segments.map((s) => (
            <div key={s.key} className="min-w-0">
              <dt className="flex items-center gap-1.5 text-xs text-muted-foreground sm:text-[0.8125rem]">
                <span className={cn("size-2 shrink-0 rounded-full", s.color)} />
                <span className="truncate">{s.label}</span>
              </dt>
              <dd className="text-metric mt-1 text-lg text-foreground sm:text-xl" title={formatINR(s.value)}>
                {formatINRCompact(s.value)}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <dl className="grid grid-cols-2 divide-x border-t bg-muted/25 lg:grid-cols-1 lg:divide-x-0 lg:divide-y lg:border-t-0 lg:border-l">
        <CollectionFigure label="Collected today" value={today} />
        <CollectionFigure label="Collected this month" value={month} />
      </dl>
    </section>
  );
}

function CollectionFigure({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col justify-center px-5 py-4 sm:px-6">
      <dt className="text-[0.8125rem] text-muted-foreground">{label}</dt>
      <dd className="text-metric mt-1 text-2xl text-foreground" title={formatINR(value)}>
        {formatINRCompact(value)}
      </dd>
    </div>
  );
}

export type StudentFeeLedgerRow = {
  id: string;
  name: string;
  admissionNumber: string;
  className: string;
  photoUrl: string | null;
  payable: number;
  paid: number;
  outstanding: number;
  overdue: boolean;
};

/** Spreadsheet label for a row's balance — matches the badge in the list. */
export function balanceLabel(row: Pick<StudentFeeLedgerRow, "payable" | "outstanding" | "overdue">) {
  if (row.payable <= 0) return "No fees";
  if (row.outstanding <= 0) return "Paid up";
  return row.overdue ? "Overdue" : "Due";
}

const BADGE_STATUS = { "No fees": "INACTIVE", "Paid up": "PAID", Overdue: "OVERDUE", Due: "PENDING" } as const;

function balanceBadge(row: StudentFeeLedgerRow) {
  const label = balanceLabel(row);
  return <StatusBadge status={BADGE_STATUS[label]} label={label} />;
}

const GRID = "md:grid-cols-[minmax(0,1fr)_7rem_minmax(0,10rem)_7.5rem_6rem_1rem]";

/**
 * Every student's fee position for the year — payable, paid, outstanding and
 * a balance badge — driven by the search / class / balance filters in
 * `toolbar`. Each row opens that student's full fee ledger.
 */
export function StudentFeeLedger({
  rows,
  toolbar,
  filtered,
  footer,
  actions,
}: {
  rows: StudentFeeLedgerRow[];
  toolbar: ReactNode;
  filtered: boolean;
  footer?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section>
      <div className="mb-3 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-heading">Student fees</h2>
          <p className="mt-0.5 text-caption">Find a student to see their dues, payments and receipts</p>
        </div>
        {actions ? <div className="shrink-0 print:hidden">{actions}</div> : null}
      </div>
      <div className="mb-3">{toolbar}</div>

      <div className="surface overflow-hidden">
        {rows.length === 0 ? (
          filtered ? (
            <EmptyState
              icon={SearchX}
              bordered={false}
              title="No students match"
              description="Try a different name, or clear the filters."
            />
          ) : (
            <EmptyState icon={CircleCheck} bordered={false} title="No students yet" description="Students with fees this year will appear here." />
          )
        ) : (
          <>
            <div className={cn("hidden items-center gap-4 border-b bg-muted/30 px-5 py-2.5 md:grid", GRID)}>
              <span className="text-label">Student</span>
              <span className="text-label">Class</span>
              <span className="text-label">Paid</span>
              <span className="text-label text-right">Outstanding</span>
              <span className="text-label">Status</span>
              <span />
            </div>
            <ul className="divide-y">
              {rows.map((row) => {
                const paidPct = percent(row.paid, row.payable);
                return (
                  <li key={row.id}>
                    <Link
                      href={`/fees/students/${row.id}`}
                      className={cn(
                        "group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 transition-colors hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none md:gap-4 md:px-5",
                        GRID
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <PersonAvatar name={row.name} photoUrl={row.photoUrl} />
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-foreground">{row.name}</span>
                          <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                            <span className="md:hidden">{row.className} · </span>
                            {row.admissionNumber}
                          </span>
                        </span>
                      </span>

                      <span className="hidden md:block">
                        <span className="inline-flex rounded-md border bg-muted/40 px-2 py-0.5 text-xs font-medium text-muted-foreground">
                          {row.className}
                        </span>
                      </span>

                      <span className="hidden min-w-0 md:block">
                        <span className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="text-foreground tabular-nums">{formatINR(row.paid)}</span>
                          <span className="text-subtle-foreground tabular-nums">{paidPct.toFixed(0)}%</span>
                        </span>
                        <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-muted">
                          <span className="block h-full rounded-full bg-emerald/80" style={{ width: `${paidPct}%` }} />
                        </span>
                      </span>

                      {/* Phones: amount over badge, right-aligned. Desktop: separate columns. */}
                      <span className="flex flex-col items-end gap-1 md:contents">
                        <span
                          className={cn(
                            "font-semibold tabular-nums md:text-right",
                            row.outstanding > 0 ? "text-foreground" : "text-muted-foreground"
                          )}
                        >
                          {formatINR(row.outstanding)}
                        </span>
                        <span>{balanceBadge(row)}</span>
                      </span>

                      <ChevronRight className="hidden size-4 text-subtle-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground md:block" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
      {footer}
    </section>
  );
}
