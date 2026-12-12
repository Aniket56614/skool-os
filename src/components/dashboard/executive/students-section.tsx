import { CalendarCheck, AlertTriangle, Layers } from "lucide-react";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { ClassStrengthCard } from "@/components/dashboard/class-strength-card";
import { EmptyState } from "@/components/shared/empty-state";
import { SectionCard } from "./section-heading";
import type { ExecutiveDashboardData } from "@/lib/dashboard/executive";

export function StudentsSection({
  data,
}: {
  data: ExecutiveDashboardData["students"];
}) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <KpiCard
          index={0}
          label="30-Day Attendance"
          value={
            data.thirtyDayAttendancePct !== null
              ? Math.round(data.thirtyDayAttendancePct)
              : 0
          }
          suffix={data.thirtyDayAttendancePct !== null ? "%" : ""}
          icon={CalendarCheck}
          tone={data.thirtyDayAttendancePct === null ? "warning" : "success"}
          trend={{
            direction: "flat",
            label: "school-wide",
            comparison: "last 30 days",
          }}
        />
        <KpiCard
          index={1}
          label="Chronic Absenteeism"
          value={data.chronicAbsenteeism.count}
          icon={AlertTriangle}
          tone={data.chronicAbsenteeism.count > 0 ? "danger" : "success"}
          trend={{
            direction: "flat",
            label: `< ${data.chronicAbsenteeism.thresholdPct}%`,
            comparison: "30-day attendance",
          }}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card-surface p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-heading text-base font-semibold">
              Class Strength
            </h3>
          </div>
          <ClassStrengthCard rows={data.classStrength} />
        </div>

        <SectionCard
          icon={AlertTriangle}
          tone="danger"
          title="Chronic Absenteeism Watchlist"
        >
          {data.chronicAbsenteeism.students.length === 0 ? (
            <EmptyState
              icon={Layers}
              title="No students flagged"
              description={`No student has fallen below ${data.chronicAbsenteeism.thresholdPct}% attendance in the last 30 days.`}
            />
          ) : (
            <ul className="space-y-2.5">
              {data.chronicAbsenteeism.students.map((s) => (
                <li
                  key={s.id}
                  className="flex items-center justify-between text-sm"
                >
                  <span className="min-w-0 truncate">
                    <span className="font-medium">{s.name}</span>{" "}
                    <span className="text-muted-foreground">
                      · {s.className} {s.sectionName}
                    </span>
                  </span>
                  <span className="shrink-0 font-medium text-destructive">
                    {s.attendancePct}%
                  </span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
