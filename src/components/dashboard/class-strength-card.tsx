import { EmptyState } from "@/components/shared/empty-state";
import { Layers } from "lucide-react";

export type ClassStrengthRow = { className: string; count: number };

export function ClassStrengthCard({ rows }: { rows: ClassStrengthRow[] }) {
  if (rows.length === 0) {
    return <EmptyState icon={Layers} title="No classes yet" description="Add classes in School Setup to see strength here." />;
  }

  const max = Math.max(...rows.map((r) => r.count), 1);
  const barColors = [
    "bg-blue",
    "bg-violet",
    "bg-emerald",
    "bg-amber",
    "bg-rose",
    "bg-amber",
    "bg-cyan",
    "bg-violet",
  ];

  return (
    <div className="space-y-3">
      {rows.map((row, i) => (
        <div key={row.className} className="space-y-1">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">{row.className}</span>
            <span className="text-muted-foreground">{row.count}</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={`h-full rounded-full ${barColors[i % barColors.length]} transition-all duration-700 ease-out`}
              style={{ width: `${Math.max((row.count / max) * 100, 4)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
