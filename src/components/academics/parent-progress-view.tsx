import { BookOpen } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Panel } from "@/components/shared/panel";
import { UnitProgressRow } from "./unit-progress-row";
import { unitCompletionPercent, averageCompletionPercent, isUnitDelayed } from "./syllabus-utils";

type Topic = { id: string; isCompleted: boolean };
type Unit = { id: string; label: string; targetDate: Date | null; topics: Topic[] };
type SubjectGroup = { subjectId: string; subjectName: string; units: Unit[] };

export function ParentProgressView({ subjects }: { subjects: SubjectGroup[] }) {
  if (subjects.length === 0) {
    return (
      <EmptyState icon={BookOpen} title="No syllabus yet" description="The school hasn't published syllabus units for this class yet." />
    );
  }

  return (
    <div className="grid items-start gap-3 sm:gap-4 lg:grid-cols-2">
      {subjects.map((subject) => {
        const percent = averageCompletionPercent(subject.units.map((u) => u.topics));
        return (
          <Panel
            key={subject.subjectId}
            title={subject.subjectName}
            description={`${subject.units.length} unit${subject.units.length === 1 ? "" : "s"}`}
            flush
            action={<span className="text-metric text-lg text-foreground tabular-nums">{percent}%</span>}
          >
            <ul className="divide-y">
              {subject.units.map((unit) => {
                const unitPercent = unitCompletionPercent(unit.topics);
                return (
                  <li key={unit.id} className="flex px-4 py-3 sm:px-5">
                    <UnitProgressRow
                      name={unit.label}
                      percent={unitPercent}
                      targetDate={unit.targetDate}
                      delayed={isUnitDelayed(unit.targetDate, unitPercent)}
                    />
                  </li>
                );
              })}
            </ul>
          </Panel>
        );
      })}
    </div>
  );
}
