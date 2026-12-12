import Link from "next/link";
import { Wallet, AlertCircle, TrendingUp, ArrowUpRight } from "lucide-react";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { Button } from "@/components/ui/button";
import { CollectionTrendChart } from "./collection-trend-chart";
import type { ExecutiveDashboardData } from "@/lib/dashboard/executive";

export function FinanceSection({ data }: { data: ExecutiveDashboardData["finance"] }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          index={0}
          label="Collected This Month"
          value={data.collectedThisMonth}
          prefix="₹"
          icon={Wallet}
          tone="success"
        />
        <KpiCard index={1} label="Outstanding Fees" value={data.outstandingTotal} prefix="₹" icon={AlertCircle} tone="warning" />
        <KpiCard
          index={2}
          label="Overdue Payments"
          value={data.overdueCount}
          icon={AlertCircle}
          tone={data.overdueCount > 0 ? "danger" : "success"}
          trend={{ direction: "flat", label: `₹${data.overdueAmount.toLocaleString("en-IN")}`, comparison: "overdue amount" }}
        />
        <KpiCard
          index={3}
          label="6-Month Collection"
          value={data.collectionTrend.reduce((s, p) => s + p.amount, 0)}
          prefix="₹"
          icon={TrendingUp}
          tone="info"
        />
      </div>

      <div className="card-surface p-5">
        <div className="mb-1 flex items-center justify-between">
          <h3 className="font-heading text-base font-semibold">Fee Collection Trend</h3>
          <Button asChild variant="ghost" size="sm">
            <Link href="/fees">
              View Fees <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
        <p className="mb-2 text-xs text-muted-foreground">Last 6 months</p>
        <CollectionTrendChart data={data.collectionTrend} />
      </div>
    </div>
  );
}
