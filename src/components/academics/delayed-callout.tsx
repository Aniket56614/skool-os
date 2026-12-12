import Link from "next/link";
import { AlertTriangle, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

type DelayedItem = {
  unitId: string;
  unitName: string;
  className: string;
  subjectName: string;
  classId: string;
  subjectId: string;
};

/**
 * A one-line amber strip ("9 units behind schedule") that opens into the
 * affected class + subject pairs as links — so a long list never pushes the
 * page content down unless someone asks for it.
 */
export function DelayedCallout({
  items,
  activeClassId,
  activeSubjectId,
}: {
  items: DelayedItem[];
  activeClassId?: string;
  activeSubjectId?: string;
}) {
  if (items.length === 0) return null;

  // Group by class, then by subject, keeping the order the units arrived in.
  const byClass = new Map<string, { className: string; subjects: Map<string, { subjectName: string; count: number }> }>();
  for (const item of items) {
    const group = byClass.get(item.classId) ?? { className: item.className, subjects: new Map() };
    const subject = group.subjects.get(item.subjectId) ?? { subjectName: item.subjectName, count: 0 };
    subject.count += 1;
    group.subjects.set(item.subjectId, subject);
    byClass.set(item.classId, group);
  }
  const pairCount = [...byClass.values()].reduce((n, g) => n + g.subjects.size, 0);

  return (
    <details className="group/delayed tone-amber mb-4 rounded-xl border border-tone/25 bg-tone/[0.06]">
      <summary className="flex cursor-pointer list-none items-center gap-2.5 px-3.5 py-2.5 text-sm select-none [&::-webkit-details-marker]:hidden">
        <AlertTriangle className="size-4 shrink-0 text-tone" />
        <span className="min-w-0 flex-1">
          <span className="font-medium text-tone">
            {items.length} unit{items.length === 1 ? "" : "s"} behind schedule
          </span>
          <span className="text-muted-foreground max-sm:hidden">
            {" "}
            · past target date in {pairCount} class subject{pairCount === 1 ? "" : "s"}
          </span>
        </span>
        <span className="text-xs text-muted-foreground group-open/delayed:hidden">Show</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open/delayed:rotate-180" />
      </summary>
      <div className="space-y-2.5 border-t border-tone/15 px-3.5 py-3">
        {[...byClass.entries()].map(([classId, group]) => (
          <div key={classId} className="flex flex-col gap-1.5 sm:flex-row sm:items-baseline sm:gap-3">
            <p className="w-24 shrink-0 text-xs font-medium text-muted-foreground">{group.className}</p>
            <div className="flex flex-wrap gap-1.5">
              {[...group.subjects.entries()].map(([subjectId, s]) => {
                const active = classId === activeClassId && subjectId === activeSubjectId;
                return (
                  <Link
                    key={subjectId}
                    href={`/academics?classId=${classId}&subjectId=${subjectId}`}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors",
                      active
                        ? "border-tone/40 bg-tone/15 text-foreground"
                        : "border-border bg-surface-raised/60 text-foreground hover:border-border-strong hover:bg-accent"
                    )}
                  >
                    {s.subjectName}
                    {s.count > 1 ? <span className="tabular-nums text-tone">{s.count}</span> : null}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}
