import { cn } from "@/lib/utils";

export type LeaveBalanceItem = {
  leaveTypeId: string;
  leaveTypeName: string;
  allocated: number;
  used: number;
};

/**
 * The year's leave balance as one compact ledger: a headline of paid days
 * left, then a row per leave type with a thin "remaining" bar. Types with no
 * quota (e.g. leave without pay) are unlimited and show only what was used.
 */
export function LeaveBalanceCards({ balances }: { balances: LeaveBalanceItem[] }) {
  if (balances.length === 0) {
    return <p className="text-sm text-muted-foreground">No leave types configured yet.</p>;
  }

  const paid = balances.filter((b) => b.allocated > 0);
  const totalAllocated = paid.reduce((n, b) => n + b.allocated, 0);
  const totalLeft = paid.reduce((n, b) => n + Math.max(0, b.allocated - b.used), 0);
  const totalUsed = balances.reduce((n, b) => n + b.used, 0);

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-label">Paid days left</p>
          <p className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-metric text-4xl text-foreground">{totalLeft}</span>
            <span className="text-sm text-muted-foreground">of {totalAllocated}</span>
          </p>
        </div>
        <p className="pb-0.5 text-right text-xs text-subtle-foreground">
          {totalUsed} day{totalUsed === 1 ? "" : "s"} taken
        </p>
      </div>

      <ul className="space-y-4 border-t pt-4">
        {balances.map((b) => {
          const unlimited = b.allocated <= 0;
          const left = Math.max(0, b.allocated - b.used);
          const pctLeft = unlimited ? 0 : Math.round((left / b.allocated) * 100);
          return (
            <li key={b.leaveTypeId} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate text-foreground">{b.leaveTypeName}</span>
                {unlimited ? (
                  <span className="shrink-0 text-xs text-subtle-foreground">
                    Unpaid · {b.used} used
                  </span>
                ) : (
                  <span className="shrink-0 tabular-nums">
                    <span className="font-medium text-foreground">{left}</span>
                    <span className="text-xs text-subtle-foreground"> / {b.allocated}</span>
                  </span>
                )}
              </div>
              {unlimited ? null : (
                <div
                  className="h-1 overflow-hidden rounded-full bg-muted"
                  role="meter"
                  aria-label={`${b.leaveTypeName} remaining`}
                  aria-valuemin={0}
                  aria-valuemax={b.allocated}
                  aria-valuenow={left}
                >
                  <div
                    className={cn(
                      "h-full rounded-full transition-[width] duration-500",
                      pctLeft === 0 ? "bg-rose" : pctLeft <= 25 ? "bg-amber" : "bg-primary"
                    )}
                    style={{ width: `${pctLeft}%` }}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
