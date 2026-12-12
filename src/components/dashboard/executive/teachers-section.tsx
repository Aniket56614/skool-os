import { BarChart3 } from "lucide-react";
import { MetricBarList } from "./metric-bar-list";
import { SectionCard } from "./section-heading";
import type { ExecutiveDashboardData } from "@/lib/dashboard/executive";

export function TeachersSection({ data }: { data: ExecutiveDashboardData["teachers"] }) {
  return (
    <SectionCard icon={BarChart3} tone="info" title="Teacher Workload">
      <p className="mb-3 -mt-1 text-xs text-muted-foreground">Periods per week, current timetable</p>
      <MetricBarList
        rows={data.workload.map((w) => ({ key: w.staffId, label: w.name, value: w.periodsPerWeek }))}
        formatValue={(v) => `${v} periods`}
        tone="info"
        emptyIcon={BarChart3}
        emptyTitle="No timetable data"
        emptyDescription="Workload will appear once the timetable is published for this academic year."
      />
    </SectionCard>
  );
}
