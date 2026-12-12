"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { toggleSyllabusTopic } from "@/actions/academic-tracking";
import { Panel } from "@/components/shared/panel";
import { Checkbox } from "@/components/ui/checkbox";
import { BookOpen, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { UnitProgressRow } from "./unit-progress-row";
import { unitCompletionPercent, isUnitDelayed } from "./syllabus-utils";

type Topic = { id: string; name: string; isCompleted: boolean };
type Unit = { id: string; name: string; label: string; targetDate: Date | null; topics: Topic[] };

export function TeacherUnitsPanel({ units, title, description }: { units: Unit[]; title: string; description: string }) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  // Ticks show immediately; the server copy replaces them once it revalidates.
  const [optimistic, setOptimistic] = useState<Record<string, boolean>>({});
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set());
  const [, startTransition] = useTransition();

  function handleToggle(topicId: string, isCompleted: boolean) {
    setOptimistic((o) => ({ ...o, [topicId]: isCompleted }));
    setSavingIds((s) => new Set(s).add(topicId));
    startTransition(async () => {
      const result = await toggleSyllabusTopic({ topicId, isCompleted });
      if (result.error) toast.error(result.error);
      setOptimistic((o) => {
        const next = { ...o };
        delete next[topicId];
        return next;
      });
      setSavingIds((s) => {
        const next = new Set(s);
        next.delete(topicId);
        return next;
      });
    });
  }

  return (
    <Panel title={title} description={description} icon={BookOpen} flush>
      {units.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground sm:px-5">
          No syllabus units have been set up for this class and subject yet.
        </p>
      ) : (
        <ul className="divide-y">
          {units.map((unit) => {
            const topics = unit.topics.map((t) => (t.id in optimistic ? { ...t, isCompleted: optimistic[t.id] } : t));
            const percent = unitCompletionPercent(topics);
            const delayed = isUnitDelayed(unit.targetDate, percent);
            const isOpen = !!expanded[unit.id];
            const done = topics.filter((t) => t.isCompleted).length;

            return (
              <li key={unit.id}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  className="flex w-full items-start gap-2 px-3.5 py-3 text-left outline-none hover:bg-accent/40 focus-visible:bg-accent/40 sm:px-4.5"
                  onClick={() => setExpanded((e) => ({ ...e, [unit.id]: !e[unit.id] }))}
                >
                  <ChevronRight
                    className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-200", isOpen && "rotate-90")}
                  />
                  <UnitProgressRow
                    name={unit.label}
                    percent={percent}
                    targetDate={unit.targetDate}
                    delayed={delayed}
                    meta={topics.length > 0 ? `${done} of ${topics.length} topics` : "No topics yet"}
                  />
                </button>

                {isOpen ? (
                  <div className="pb-3 pl-10 pr-3.5 sm:pl-11 sm:pr-5">
                    {topics.length === 0 ? (
                      <p className="border-l pl-3 text-sm text-muted-foreground">No topics yet.</p>
                    ) : (
                      <ul className="grid gap-x-6 border-l pl-1.5 md:grid-cols-2">
                        {topics.map((topic) => (
                          <li key={topic.id}>
                            <label className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-md px-1.5 text-sm hover:bg-accent/40">
                              <Checkbox
                                checked={topic.isCompleted}
                                disabled={savingIds.has(topic.id)}
                                onCheckedChange={(checked) => handleToggle(topic.id, checked === true)}
                              />
                              <span className={cn("min-w-0", topic.isCompleted && "text-muted-foreground")}>
                                {topic.name}
                              </span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
