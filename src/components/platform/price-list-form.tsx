"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import type { BillingCycle, SchoolPlan } from "@prisma/client";
import { savePriceList } from "@/actions/billing";
import { PLAN_LABELS, SCHOOL_PLANS } from "@/lib/plans";
import { Button } from "@/components/ui/button";
import { AmountInput } from "@/components/ui/amount-input";

const CYCLES: BillingCycle[] = ["MONTHLY", "YEARLY"];
const CYCLE_LABELS: Record<BillingCycle, string> = { MONTHLY: "Monthly", YEARLY: "Yearly" };

/**
 * One row per plan with its monthly and yearly price side by side, full-width
 * fields so a five- or six-figure price is always readable. Rows stack on phones.
 */
export function PriceListForm({ prices }: { prices: Record<SchoolPlan, Record<BillingCycle, number>> }) {
  const [values, setValues] = useState(() =>
    Object.fromEntries(SCHOOL_PLANS.map((p) => [p, Object.fromEntries(CYCLES.map((c) => [c, String(prices[p][c])]))])) as Record<
      SchoolPlan,
      Record<BillingCycle, string>
    >
  );
  const [isPending, startTransition] = useTransition();
  const yearlySaving = (plan: SchoolPlan) => {
    const m = Number(values[plan].MONTHLY);
    const y = Number(values[plan].YEARLY);
    return m > 0 && y > 0 && y < m * 12 ? Math.round((1 - y / (m * 12)) * 100) : null;
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const result = await savePriceList(SCHOOL_PLANS.flatMap((plan) => CYCLES.map((cycle) => ({ plan, cycle, amount: Number(values[plan][cycle] || 0) }))));
          if (result.error) toast.error(result.error);
          else toast.success(result.success);
        });
      }}
    >
      <div className="overflow-hidden rounded-lg border">
        <div className="hidden grid-cols-[8rem_minmax(0,15rem)_minmax(0,15rem)] gap-4 border-b bg-muted/30 px-4 py-2 text-xs font-medium text-subtle-foreground sm:grid">
          <span>Plan</span>
          <span>Monthly (₹)</span>
          <span>Yearly (₹)</span>
        </div>
        <ul className="divide-y divide-border">
          {SCHOOL_PLANS.map((plan) => {
            const saving = yearlySaving(plan);
            return (
              <li key={plan} className="grid grid-cols-2 items-start gap-3 px-4 py-3.5 sm:grid-cols-[8rem_minmax(0,15rem)_minmax(0,15rem)] sm:items-center sm:gap-4">
                <div className="col-span-2 sm:col-span-1">
                  <p className="text-sm font-semibold">{PLAN_LABELS[plan]}</p>
                  {saving ? <p className="text-xs text-subtle-foreground">Yearly saves {saving}%</p> : null}
                </div>
                {CYCLES.map((cycle) => (
                  <div key={cycle} className="min-w-0 space-y-1.5">
                    <label htmlFor={`price-${plan}-${cycle}`} className="text-xs text-muted-foreground sm:sr-only">
                      {CYCLE_LABELS[cycle]} (₹)
                    </label>
                    <AmountInput
                      id={`price-${plan}-${cycle}`}
                      prefix="₹"
                      value={values[plan][cycle]}
                      onValueChange={(v) => setValues((s) => ({ ...s, [plan]: { ...s[plan], [cycle]: v } }))}
                      aria-label={`${PLAN_LABELS[plan]} ${CYCLE_LABELS[cycle].toLowerCase()} price`}
                    />
                  </div>
                ))}
              </li>
            );
          })}
        </ul>
      </div>
      <Button type="submit" size="sm" loading={isPending} className="max-sm:w-full">
        Save prices
      </Button>
    </form>
  );
}
