import { BookOpen, TrendingDown, TrendingUp, FileText } from "lucide-react";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { MetricBarList } from "./metric-bar-list";
import { SectionCard } from "./section-heading";
import type { ExecutiveDashboardData } from "@/lib/dashboard/executive";

export function AcademicsSection({ data }: { data: ExecutiveDashboardData["academics"] }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiCard
          index={0}
          label="Syllabus Completion"
          value={data.syllabusCompletionPct ?? 0}
          suffix={data.syllabusCompletionPct !== null ? "%" : ""}
          icon={BookOpen}
          tone={data.syllabusCompletionPct === null || data.syllabusCompletionPct >= 60 ? "success" : "warning"}
        />
        <KpiCard
          index={1}
          label={data.latestExam ? `Latest Exam — ${data.latestExam.name}` : "Latest Exam"}
          value={data.latestExam?.avgPct ?? 0}
          suffix={data.latestExam?.avgPct !== null && data.latestExam?.avgPct !== undefined ? "%" : ""}
          icon={FileText}
          tone="info"
        />
        <KpiCard
          index={2}
          label="Subjects Below 50%"
          value={data.weakSubjects.length}
          icon={TrendingDown}
          tone={data.weakSubjects.length > 0 ? "danger" : "success"}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard icon={TrendingDown} tone="danger" title="Weak Subjects">
          <p className="mb-3 -mt-1 text-xs text-muted-foreground">Average score below 50%, current academic year</p>
          <MetricBarList
            rows={data.weakSubjects.map((s) => ({ key: s.subjectId, label: s.name, value: s.avgPct }))}
            max={100}
            formatValue={(v) => `${v}%`}
            tone="danger"
            emptyIcon={TrendingUp}
            emptyTitle="No weak subjects"
            emptyDescription="Every subject is averaging 50% or above."
          />
        </SectionCard>

        <SectionCard icon={TrendingUp} tone="success" title="Class Performance">
          <p className="mb-3 -mt-1 text-xs text-muted-foreground">Average exam score by class</p>
          <MetricBarList
            rows={data.classPerformance.map((c) => ({ key: c.classId, label: c.name, value: c.avgPct }))}
            max={100}
            formatValue={(v) => `${v}%`}
            tone="success"
            emptyIcon={FileText}
            emptyTitle="No exam results yet"
            emptyDescription="Class performance will appear once marks are entered."
          />
        </SectionCard>
      </div>
    </div>
  );
}
