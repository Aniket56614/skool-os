import { requirePermission } from "@/lib/auth/guard";
import { reportsForRole } from "@/lib/reports/registry";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { ReportCatalog, type CatalogEntry } from "@/components/reports/report-catalog";
import { FileBarChart } from "lucide-react";
import type { FilterDef } from "@/lib/reports/types";

/** The filter tags on a card: a from/to pair reads as one "Date range". */
function filterTags(filters: FilterDef[]): string[] {
  const tags = filters.filter((f) => f.name !== "to").map((f) => (f.name === "from" ? "Date range" : f.label));
  return [...new Set(tags)];
}

export default async function ReportsPage() {
  const session = await requirePermission("reports.view");
  const reports = reportsForRole(session);

  const entries: CatalogEntry[] = reports.map((r) => ({
    key: r.key,
    title: r.title,
    description: r.description,
    answers: r.answers,
    category: r.category,
    filters: filterTags(r.filters),
  }));

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Findings, trends and the detail behind them — filter any report, then print, export or share the exact view."
        icon={FileBarChart}
      />

      {entries.length === 0 ? (
        <EmptyState icon={FileBarChart} title="No reports available" description="Your role has no reports assigned." />
      ) : (
        <ReportCatalog reports={entries} />
      )}
    </div>
  );
}
